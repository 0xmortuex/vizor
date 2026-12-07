/**
 * ptt: the Windows mute of recording devices (IAudioEndpointVolume::SetMute / GetMute), and the list of
 * the connected recording devices with the defaults.
 *
 * Push-to-talk switches the mute every time the key goes down or up, so a PowerShell per switch (half a
 * second or more) is far too slow. One PowerShell is started when push-to-talk is turned on and kept: it
 * compiles a little C# once (the same Core Audio interfaces the mixer and the output-device switch use)
 * and then answers one JSON line per request on stdin/stdout, in a few milliseconds. It is ended when
 * push-to-talk is turned off and when Vizor quits; if it dies, the next request starts a new one.
 *
 * Nothing else about a device is read or changed: no volume, no format, no default.
 *
 * Safe mode and the tests use `MemoryCaptureBackend`: no real device is ever touched.
 */
import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import type { CaptureDevice, CaptureList } from '../../shared/ptt'
import { t } from '../i18n'

export interface CaptureBackend {
  /** The connected recording devices (with their mute now) and the two defaults. Raises when they cannot be read. */
  list(): Promise<CaptureList>
  /** Set one device's mute and read it back. Raises when the device is not connected or Windows did not change it. */
  setMute(id: string, muted: boolean): Promise<void>
  /** End what was started (the PowerShell); the next call starts it again. */
  close(): void
}

// ---- the persistent PowerShell ------------------------------------------------------------------

const CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class PttRow { public string Id; public string Name; public bool Muted; }

[StructLayout(LayoutKind.Sequential)] public struct PttPropKey { public Guid fmtid; public int pid; }
[StructLayout(LayoutKind.Explicit)] public struct PttPropVar {
  [FieldOffset(0)] public ushort vt;
  [FieldOffset(8)] public IntPtr p;
  [FieldOffset(16)] public long pad;
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] public class PttEnumeratorCom { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPttEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IPttCollection devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IPttDevice endpoint);
  [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IPttDevice device);
  [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
  [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
}
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPttCollection {
  [PreserveSig] int GetCount(out int count);
  [PreserveSig] int Item(int index, out IPttDevice device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPttDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
  [PreserveSig] int OpenPropertyStore(int access, out IPttPropertyStore properties);
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  [PreserveSig] int GetState(out int state);
}
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPttPropertyStore {
  [PreserveSig] int GetCount(out int count);
  [PreserveSig] int GetAt(int index, out PttPropKey key);
  [PreserveSig] int GetValue(ref PttPropKey key, out PttPropVar value);
  [PreserveSig] int SetValue(ref PttPropKey key, ref PttPropVar value);
  [PreserveSig] int Commit();
}
// IAudioEndpointVolume: only GetMute and SetMute are called; the methods before them are declared so the
// vtable slots line up.
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPttVolume {
  [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
  [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
  [PreserveSig] int GetChannelCount(out uint count);
  [PreserveSig] int SetMasterVolumeLevel(float db, ref Guid ctx);
  [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
  [PreserveSig] int GetMasterVolumeLevel(out float db);
  [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
  [PreserveSig] int SetChannelVolumeLevel(uint channel, float db, ref Guid ctx);
  [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid ctx);
  [PreserveSig] int GetChannelVolumeLevel(uint channel, out float db);
  [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

public static class PttCapture {
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PttPropVar pv);
  static void Check(int hr, string what) { if (hr < 0) throw new InvalidOperationException(what + " failed (0x" + hr.ToString("X8") + ")"); }
  static IPttEnumerator en;
  static IPttEnumerator Enumerator() { if (en == null) en = (IPttEnumerator)(new PttEnumeratorCom()); return en; }

  static string NameOf(IPttDevice d) {
    IPttPropertyStore store;
    if (d.OpenPropertyStore(0, out store) < 0 || store == null) return "";
    var key = new PttPropKey(); key.fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); key.pid = 14;
    PttPropVar v;
    if (store.GetValue(ref key, out v) < 0) return "";
    string name = v.vt == 31 && v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : "";
    PropVariantClear(ref v);
    return name ?? "";
  }

  static IPttVolume VolumeOf(IPttDevice d) {
    Guid iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
    object o; Check(d.Activate(ref iid, 23, IntPtr.Zero, out o), "Opening the device's volume");
    return (IPttVolume)o;
  }

  public static List<PttRow> List() {
    var rows = new List<PttRow>();
    IPttCollection devs;
    Check(Enumerator().EnumAudioEndpoints(1, 1, out devs), "Listing the recording devices");
    int n; Check(devs.GetCount(out n), "Counting the recording devices");
    for (int i = 0; i < n; i++) {
      IPttDevice d; if (devs.Item(i, out d) < 0) continue;
      string id; if (d.GetId(out id) < 0 || id == null) continue;
      bool m; Check(VolumeOf(d).GetMute(out m), "Reading the mute");
      var r = new PttRow(); r.Id = id; r.Name = NameOf(d); r.Muted = m;
      rows.Add(r);
    }
    return rows;
  }

  /** The default recording device of one role (0 console, 2 communications), or "" when there is none. */
  public static string DefaultOf(int role) {
    IPttDevice d;
    if (Enumerator().GetDefaultAudioEndpoint(1, role, out d) < 0 || d == null) return "";
    string id; if (d.GetId(out id) < 0 || id == null) return "";
    return id;
  }

  /** Set and read back. Raises when the device is not a connected recording device or the mute did not change. */
  public static bool SetMute(string id, bool mute) {
    IPttDevice d;
    if (Enumerator().GetDevice(id, out d) < 0 || d == null) throw new InvalidOperationException("NOTCONNECTED");
    int state; if (d.GetState(out state) < 0 || state != 1) throw new InvalidOperationException("NOTCONNECTED");
    var v = VolumeOf(d);
    Guid ctx = Guid.Empty;
    Check(v.SetMute(mute, ref ctx), "Setting the mute");
    bool now; Check(v.GetMute(out now), "Reading the mute back");
    if (now != mute) throw new InvalidOperationException("Windows did not change the mute.");
    return now;
  }
}
`

const SCRIPT = `$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
[Console]::InputEncoding=[System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${CSHARP}
'@
[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $n = 0
  try {
    $req = $line | ConvertFrom-Json
    $n = [int]$req.n
    if ($req.op -eq 'list') {
      $rows = @([PttCapture]::List() | ForEach-Object { [pscustomobject]@{ id=$_.Id; name=$_.Name; muted=$_.Muted } })
      $out = [pscustomobject]@{ n=$n; ok=$true; devices=$rows; defaultId=[PttCapture]::DefaultOf(0); commsId=[PttCapture]::DefaultOf(2) }
    } elseif ($req.op -eq 'set') {
      $m = [PttCapture]::SetMute([string]$req.id, [bool]$req.muted)
      $out = [pscustomobject]@{ n=$n; ok=$true; muted=$m }
    } else { throw ('unknown request ' + $req.op) }
  } catch {
    $out = [pscustomobject]@{ n=$n; ok=$false; error=$_.Exception.Message }
  }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $out -Compress -Depth 4))
  [Console]::Out.Flush()
}
`

const idOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** Reads one answer of the list request. Exported for the tests. */
export function parseCaptureList(r: Record<string, unknown>): CaptureList {
  const raw = r['devices']
  const list = Array.isArray(raw) ? (raw as unknown[]) : raw && typeof raw === 'object' ? [raw] : []
  const devices: CaptureDevice[] = []
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue
    const d = item as Record<string, unknown>
    if (typeof d['id'] !== 'string' || d['id'] === '' || typeof d['muted'] !== 'boolean') continue
    devices.push({ id: d['id'], name: typeof d['name'] === 'string' && d['name'] !== '' ? d['name'] : d['id'], muted: d['muted'] })
  }
  return { devices, defaultId: idOrNull(r['defaultId']), commsId: idOrNull(r['commsId']) }
}

interface Pending {
  resolve: (r: Record<string, unknown>) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export type SpawnPowerShell = (args: readonly string[]) => ChildProcessWithoutNullStreams

export class PowerShellCaptureBackend implements CaptureBackend {
  private child: ChildProcessWithoutNullStreams | null = null
  private ready: Promise<void> | null = null
  private readonly pending = new Map<number, Pending>()
  private seq = 0
  private buffer = ''

  constructor(
    private readonly log: (line: string) => void,
    /** The first request waits for PowerShell and the C# compile; the later ones answer in milliseconds. */
    private readonly startTimeoutMs = 30000,
    private readonly requestTimeoutMs = 5000,
    private readonly spawn: SpawnPowerShell = (args) => nodeSpawn('powershell.exe', [...args], { windowsHide: true, shell: false })
  ) {}

  async list(): Promise<CaptureList> {
    return parseCaptureList(await this.request({ op: 'list' }))
  }

  async setMute(id: string, muted: boolean): Promise<void> {
    try {
      await this.request({ op: 'set', id, muted })
    } catch (err) {
      if ((err as Error).message === 'NOTCONNECTED') throw new Error(t('ptt.err.notConnected'), { cause: err })
      throw err
    }
  }

  close(): void {
    const child = this.child
    this.child = null
    this.ready = null
    if (child) {
      child.stdin.end()
      child.kill()
    }
    this.failAll(new Error(t('ptt.err.closed')))
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready
    if (process.platform !== 'win32') return Promise.reject(new Error(t('ptt.err.windowsOnly')))
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')]
    const child = this.spawn(args)
    this.child = child
    this.buffer = ''
    const decoder = new StringDecoder('utf8')
    let stderr = ''
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(t('ptt.err.startTimeout', { s: String(Math.round(this.startTimeoutMs / 1000)) })))
        if (this.child === child) this.close()
      }, this.startTimeoutMs)
      child.stdout.on('data', (chunk: Buffer) => {
        this.buffer += decoder.write(chunk)
        let i: number
        while ((i = this.buffer.indexOf('\n')) >= 0) {
          const line = this.buffer.slice(0, i).trim()
          this.buffer = this.buffer.slice(i + 1)
          if (line === '') continue
          if (line === '{"ready":true}') {
            clearTimeout(timer)
            this.log('ptt: the mute helper (PowerShell) is ready')
            resolve()
            continue
          }
          this.onLine(line)
        }
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-2000)
      })
      const ended = (why: string): void => {
        clearTimeout(timer)
        if (this.child !== child) return
        this.child = null
        this.ready = null
        const detail = stderr.trim().replace(/\s+/g, ' ').slice(0, 300)
        const err = new Error(t('ptt.err.helperEnded', { why: detail === '' ? why : `${why}: ${detail}` }))
        this.log(`ptt: the mute helper ended (${why}${detail === '' ? '' : `; ${detail}`})`)
        reject(err)
        this.failAll(err)
      }
      child.on('error', (err) => ended(err.message))
      child.on('exit', (code, signal) => ended(signal ? `signal ${signal}` : `exit code ${code ?? '?'}`))
    })
    return this.ready
  }

  private onLine(line: string): void {
    let r: Record<string, unknown>
    try {
      const v: unknown = JSON.parse(line)
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('not an object')
      r = v as Record<string, unknown>
    } catch (err) {
      this.log(`ptt: an answer of the mute helper could not be read (${(err as Error).message}): ${line.slice(0, 200)}`)
      return
    }
    const n = typeof r['n'] === 'number' ? r['n'] : -1
    const p = this.pending.get(n)
    if (!p) {
      this.log(`ptt: an answer of the mute helper matched no request: ${line.slice(0, 200)}`)
      return
    }
    this.pending.delete(n)
    clearTimeout(p.timer)
    if (r['ok'] === true) p.resolve(r)
    else p.reject(new Error(typeof r['error'] === 'string' ? r['error'] : t('ptt.err.badAnswer')))
  }

  private failAll(err: Error): void {
    for (const [n, p] of [...this.pending]) {
      this.pending.delete(n)
      clearTimeout(p.timer)
      p.reject(err)
    }
  }

  private async request(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await this.start()
    const child = this.child
    if (!child) throw new Error(t('ptt.err.closed'))
    return new Promise((resolve, reject) => {
      const n = ++this.seq
      const timer = setTimeout(() => {
        if (this.pending.delete(n)) reject(new Error(t('ptt.err.noAnswer', { ms: String(this.requestTimeoutMs) })))
      }, this.requestTimeoutMs)
      this.pending.set(n, { resolve, reject, timer })
      child.stdin.write(`${JSON.stringify({ ...body, n })}\n`, 'utf8')
    })
  }
}

// ---- in memory: safe mode and the tests ---------------------------------------------------------

export const SAMPLE_CAPTURE_DEVICES: CaptureDevice[] = [
  { id: '{0.0.1.00000000}.{sample-headset-mic}', name: 'Microphone (HyperX Cloud II)', muted: false },
  { id: '{0.0.1.00000000}.{sample-webcam-mic}', name: 'Microphone (C920 HD Pro Webcam)', muted: false },
  { id: '{0.0.1.00000000}.{sample-cable}', name: 'CABLE Output (VB-Audio Virtual Cable)', muted: false }
]

export class MemoryCaptureBackend implements CaptureBackend {
  devices: CaptureDevice[]
  defaultId: string | null
  commsId: string | null
  /** Every mute set, in order ("<name> muted" / "<name> on"). */
  readonly calls: string[] = []
  /** A sentence: every call raises it. */
  failWith: string | null = null
  closed = 0

  constructor(devices: CaptureDevice[] = SAMPLE_CAPTURE_DEVICES, defaultId: string | null = devices[0]?.id ?? null, commsId: string | null = defaultId) {
    this.devices = devices.map((d) => ({ ...d }))
    this.defaultId = defaultId
    this.commsId = commsId
  }

  async list(): Promise<CaptureList> {
    if (this.failWith !== null) throw new Error(this.failWith)
    return { devices: this.devices.map((d) => ({ ...d })), defaultId: this.defaultId, commsId: this.commsId }
  }

  async setMute(id: string, muted: boolean): Promise<void> {
    if (this.failWith !== null) throw new Error(this.failWith)
    const d = this.devices.find((x) => x.id === id)
    if (!d) throw new Error(t('ptt.err.notConnected'))
    d.muted = muted
    this.calls.push(`${d.name} ${muted ? 'muted' : 'on'}`)
  }

  /** The mute of one device now (tests). */
  mutedOf(id: string): boolean | undefined {
    return this.devices.find((d) => d.id === id)?.muted
  }

  close(): void {
    this.closed++
  }
}
