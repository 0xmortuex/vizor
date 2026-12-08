/**
 * appout: how the per-app device choice talks to Windows. One interface, the real PowerShell backend
 * and an in-memory one for safe mode and the tests.
 *
 * Windows keeps a device per app for Settings › Sound › Volume mixer ("App volume and device
 * preferences"). There is no documented API for it; Windows exposes it through the WinRT activation
 * factory of "Windows.Media.Internal.AudioPolicyConfig", whose interface has two ids:
 *  - 2a59116d-6c4f-45e0-a74f-707e3fef9258 on Windows 10 1803 (build 17134) up to Windows 10 22H2 (19045);
 *  - ab3d4648-e242-459f-b02f-541c70306324 from build 21390 on (Windows 11 and later).
 * Both have the same layout: after IInspectable come 19 methods Vizor never calls, then
 * SetPersistedDefaultAudioEndpoint and GetPersistedDefaultAudioEndpoint. The first id that Windows
 * answers on is used (the one expected for the build is tried first). When neither answers, the page
 * says "Not supported on this Windows version"; nothing is ever done silently.
 *
 * Narrow on purpose (same route as the mixer and the default-device switch: plain PowerShell with a
 * little inline C#, nothing downloaded or bundled):
 *  - it reads the sessions (the mixer's code), the connected devices and each app's choice;
 *  - it sets ONE app's choice for the console and multimedia roles (what Settings does), then reads it
 *    back and raises when Windows did not keep it. A device that is not connected is refused before
 *    anything changes. It never clears every app's choice and never touches a device itself.
 */
import fs from 'node:fs'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { t } from '../i18n'
import { MIXER_CSHARP } from '../mixer/backend'
import { buildOf, buildSupported, packDeviceId, preferredVariant, sameDevice, unpackDeviceId, type AppOutDevice, type AppOutFlow, type AppOutReadApp, type AppOutReading } from '../../shared/appout'

export interface AppOutSetRequest {
  /** The process of one of the app's audio sessions (Windows keeps the choice for the app, by its program). */
  pid: number
  exe: string
  flow: AppOutFlow
  /** The device id, or null for "Default". */
  id: string | null
}

export interface AppOutSetResult {
  exe: string
  flow: AppOutFlow
  ok: boolean
  /** Why not, in words, or null. */
  error: string | null
}

export interface AppOutBackend {
  /** The Windows build (0 when unknown). */
  build(): number
  /** Sessions, devices and each app's choice. Raises only when nothing could be read at all. */
  read(): Promise<AppOutReading>
  /** Change some apps' choices. One result per request, in order; a failure of one does not stop the others. */
  set(requests: readonly AppOutSetRequest[]): Promise<AppOutSetResult[]>
}

// ---- the PowerShell + C# backend --------------------------------------------------------------------

const CSHARP = String.raw`
public class AoDev { public string Id; public string Name; }
public class AoRow { public int Pid; public string Exe; public string Name; public bool Playing; public string Output; public string Input; public string Error; }

// The per-app device interface. Declared as IUnknown with IInspectable's three methods first, so both
// ids share one layout. Only the two Persisted methods are ever called.
[ComImport, Guid("2a59116d-6c4f-45e0-a74f-707e3fef9258"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAoPolicyDownlevel {
  [PreserveSig] int GetIids(out int count, out IntPtr iids);
  [PreserveSig] int GetRuntimeClassName(out IntPtr name);
  [PreserveSig] int GetTrustLevel(out int level);
  [PreserveSig] int Unused01(); [PreserveSig] int Unused02(); [PreserveSig] int Unused03(); [PreserveSig] int Unused04();
  [PreserveSig] int Unused05(); [PreserveSig] int Unused06(); [PreserveSig] int Unused07(); [PreserveSig] int Unused08();
  [PreserveSig] int Unused09(); [PreserveSig] int Unused10(); [PreserveSig] int Unused11(); [PreserveSig] int Unused12();
  [PreserveSig] int Unused13(); [PreserveSig] int Unused14(); [PreserveSig] int Unused15(); [PreserveSig] int Unused16();
  [PreserveSig] int Unused17(); [PreserveSig] int Unused18(); [PreserveSig] int Unused19();
  [PreserveSig] int SetPersistedDefaultAudioEndpoint(uint pid, int flow, int role, IntPtr deviceId);
  [PreserveSig] int GetPersistedDefaultAudioEndpoint(uint pid, int flow, int role, out IntPtr deviceId);
}
[ComImport, Guid("ab3d4648-e242-459f-b02f-541c70306324"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAoPolicyCurrent {
  [PreserveSig] int GetIids(out int count, out IntPtr iids);
  [PreserveSig] int GetRuntimeClassName(out IntPtr name);
  [PreserveSig] int GetTrustLevel(out int level);
  [PreserveSig] int Unused01(); [PreserveSig] int Unused02(); [PreserveSig] int Unused03(); [PreserveSig] int Unused04();
  [PreserveSig] int Unused05(); [PreserveSig] int Unused06(); [PreserveSig] int Unused07(); [PreserveSig] int Unused08();
  [PreserveSig] int Unused09(); [PreserveSig] int Unused10(); [PreserveSig] int Unused11(); [PreserveSig] int Unused12();
  [PreserveSig] int Unused13(); [PreserveSig] int Unused14(); [PreserveSig] int Unused15(); [PreserveSig] int Unused16();
  [PreserveSig] int Unused17(); [PreserveSig] int Unused18(); [PreserveSig] int Unused19();
  [PreserveSig] int SetPersistedDefaultAudioEndpoint(uint pid, int flow, int role, IntPtr deviceId);
  [PreserveSig] int GetPersistedDefaultAudioEndpoint(uint pid, int flow, int role, out IntPtr deviceId);
}

public static class AoPolicy {
  [DllImport("combase.dll")] static extern int RoGetActivationFactory(IntPtr classId, ref Guid iid, out IntPtr factory);
  [DllImport("combase.dll", CharSet = CharSet.Unicode)] static extern int WindowsCreateString(string text, int length, out IntPtr hstring);
  [DllImport("combase.dll")] static extern int WindowsDeleteString(IntPtr hstring);
  [DllImport("combase.dll")] static extern IntPtr WindowsGetStringRawBuffer(IntPtr hstring, out int length);

  static object factory;
  public static string Variant = "";
  public static string Problem = "";

  static void Check(int hr, string what) { if (hr < 0) throw new InvalidOperationException(what + " failed (0x" + hr.ToString("X8") + ")"); }

  /** Ask Windows for the factory on the given ids, in order ("current", "downlevel"). True when one answered. */
  public static bool Open(string first) {
    string[] order = first == "current" ? new string[] { "current", "downlevel" } : new string[] { "downlevel", "current" };
    const string cls = "Windows.Media.Internal.AudioPolicyConfig";
    IntPtr name;
    Check(WindowsCreateString(cls, cls.Length, out name), "Naming the audio policy class");
    var tried = new List<string>();
    try {
      foreach (var v in order) {
        Guid iid = v == "current" ? typeof(IAoPolicyCurrent).GUID : typeof(IAoPolicyDownlevel).GUID;
        IntPtr p;
        int hr = RoGetActivationFactory(name, ref iid, out p);
        if (hr < 0 || p == IntPtr.Zero) { tried.Add(v + " 0x" + hr.ToString("X8")); continue; }
        object o = Marshal.GetObjectForIUnknown(p);
        Marshal.Release(p);
        if (v == "current") factory = (IAoPolicyCurrent)o; else factory = (IAoPolicyDownlevel)o;
        Variant = v;
        return true;
      }
    } finally { WindowsDeleteString(name); }
    Problem = String.Join(", ", tried.ToArray());
    return false;
  }

  static int SetRaw(uint pid, int flow, int role, IntPtr h) {
    if (Variant == "current") return ((IAoPolicyCurrent)factory).SetPersistedDefaultAudioEndpoint(pid, flow, role, h);
    return ((IAoPolicyDownlevel)factory).SetPersistedDefaultAudioEndpoint(pid, flow, role, h);
  }
  static int GetRaw(uint pid, int flow, int role, out IntPtr h) {
    if (Variant == "current") return ((IAoPolicyCurrent)factory).GetPersistedDefaultAudioEndpoint(pid, flow, role, out h);
    return ((IAoPolicyDownlevel)factory).GetPersistedDefaultAudioEndpoint(pid, flow, role, out h);
  }

  /** The long device id Windows keeps for this app and direction (multimedia role), "" for Default. */
  public static string Get(int pid, int flow) {
    IntPtr h;
    Check(GetRaw((uint)pid, flow, 1, out h), "Reading the app's device");
    if (h == IntPtr.Zero) return "";
    try {
      int len; IntPtr buf = WindowsGetStringRawBuffer(h, out len);
      return buf == IntPtr.Zero ? "" : Marshal.PtrToStringUni(buf, len);
    } finally { WindowsDeleteString(h); }
  }

  /** Set the console and multimedia roles to the long device id ("" = Default). */
  public static void Put(int pid, int flow, string longId) {
    IntPtr h = IntPtr.Zero;
    if (longId != "") Check(WindowsCreateString(longId, longId.Length, out h), "Naming the device");
    try {
      Check(SetRaw((uint)pid, flow, 0, h), "Setting the app's device");
      Check(SetRaw((uint)pid, flow, 1, h), "Setting the app's device (multimedia)");
    } finally { if (h != IntPtr.Zero) WindowsDeleteString(h); }
  }
}

[StructLayout(LayoutKind.Sequential)] public struct AoPropKey { public Guid fmtid; public int pid; }
[StructLayout(LayoutKind.Explicit)] public struct AoPropVar {
  [FieldOffset(0)] public ushort vt;
  [FieldOffset(8)] public IntPtr p;
  [FieldOffset(16)] public long pad;
}
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAoPropertyStore {
  [PreserveSig] int GetCount(out int count);
  [PreserveSig] int GetAt(int index, out AoPropKey key);
  [PreserveSig] int GetValue(ref AoPropKey key, out AoPropVar value);
}

public static class AoDevices {
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref AoPropVar pv);

  static string NameOf(IMMDevice d) {
    IntPtr ps;
    if (d.OpenPropertyStore(0, out ps) < 0 || ps == IntPtr.Zero) return "";
    try {
      var store = (IAoPropertyStore)Marshal.GetObjectForIUnknown(ps);
      var key = new AoPropKey(); key.fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); key.pid = 14;
      AoPropVar v;
      if (store.GetValue(ref key, out v) < 0) return "";
      string name = v.vt == 31 && v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : "";
      PropVariantClear(ref v);
      return name ?? "";
    } finally { Marshal.Release(ps); }
  }

  /** The connected devices of one direction (0 = playback, 1 = recording). */
  public static List<AoDev> List(int flow) {
    var rows = new List<AoDev>();
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    IMMDeviceCollection devs;
    int hr = en.EnumAudioEndpoints(flow, 1, out devs);
    if (hr < 0) throw new InvalidOperationException("Listing the devices failed (0x" + hr.ToString("X8") + ")");
    int n; devs.GetCount(out n);
    for (int i = 0; i < n; i++) {
      IMMDevice d; if (devs.Item(i, out d) < 0) continue;
      string id; if (d.GetId(out id) < 0 || id == null) continue;
      var r = new AoDev(); r.Id = id; r.Name = NameOf(d);
      rows.Add(r);
    }
    return rows;
  }

  public static List<AoRow> Apps(bool canRead) {
    var rows = new List<AoRow>();
    var seen = new Dictionary<string, AoRow>();
    foreach (var s in Mixer.List()) {
      if (s.System || s.Pid == 0 || String.IsNullOrEmpty(s.Exe)) continue;
      AoRow r;
      if (seen.TryGetValue(s.Exe, out r)) { if (s.State == 1) r.Playing = true; continue; }
      r = new AoRow(); r.Pid = s.Pid; r.Exe = s.Exe; r.Name = s.Name; r.Playing = s.State == 1; r.Output = ""; r.Input = ""; r.Error = "";
      if (canRead) {
        try { r.Output = AoPolicy.Get(s.Pid, 0); r.Input = AoPolicy.Get(s.Pid, 1); } catch (Exception e) { r.Error = e.Message; }
      }
      seen[s.Exe] = r;
      rows.Add(r);
    }
    return rows;
  }
}
`

/** The mixer's C# (sessions, device enumerator) and this file's in one Add-Type: every `using` goes first, once. */
export function combinedCsharp(): string {
  const parts = [MIXER_CSHARP, CSHARP]
  const usings = new Set<string>(['using System;', 'using System.Collections.Generic;', 'using System.Runtime.InteropServices;'])
  const bodies: string[] = []
  for (const p of parts) {
    const lines = p.split('\n')
    for (const l of lines) if (/^using [\w.]+;\s*$/.test(l.trim())) usings.add(l.trim())
    bodies.push(lines.filter((l) => !/^using [\w.]+;\s*$/.test(l.trim())).join('\n'))
  }
  return `${[...usings].join('\n')}\n${bodies.join('\n')}`
}

function script(op: 'read' | 'set', arg: object): string {
  const b64 = Buffer.from(JSON.stringify(arg), 'utf8').toString('base64')
  const common = `$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${combinedCsharp()}
'@
$arg = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')) | ConvertFrom-Json
$ok = [AoPolicy]::Open([string]$arg.first)
`
  if (op === 'read') {
    return (
      common +
      `$outs = @([AoDevices]::List(0) | ForEach-Object { [pscustomobject]@{ id=$_.Id; name=$_.Name } })
$ins = @([AoDevices]::List(1) | ForEach-Object { [pscustomobject]@{ id=$_.Id; name=$_.Name } })
$apps = @([AoDevices]::Apps($ok) | ForEach-Object { [pscustomobject]@{ pid=$_.Pid; exe=$_.Exe; name=$_.Name; playing=$_.Playing; output=$_.Output; input=$_.Input; error=$_.Error } })
$out = [pscustomobject]@{ ok=$ok; variant=[AoPolicy]::Variant; problem=[AoPolicy]::Problem; outputs=$outs; inputs=$ins; apps=$apps }
Write-Output (ConvertTo-Json -InputObject $out -Compress -Depth 5)
`
    )
  }
  return (
    common +
    `if (-not $ok) { throw ('The per-app device interface did not answer: ' + [AoPolicy]::Problem) }
$outs = @([AoDevices]::List(0) | ForEach-Object { $_.Id })
$ins = @([AoDevices]::List(1) | ForEach-Object { $_.Id })
$res = @()
foreach ($r in @($arg.items)) {
  $flow = [int]$r.flow
  $known = if ($flow -eq 0) { $outs } else { $ins }
  try {
    if ([string]$r.id -ne '' -and -not ($known -contains [string]$r.id)) { throw 'NOTCONNECTED' }
    [AoPolicy]::Put([int]$r.pid, $flow, [string]$r.long)
    $now = [AoPolicy]::Get([int]$r.pid, $flow)
    $res += [pscustomobject]@{ ok=$true; now=$now; error='' }
  } catch {
    $res += [pscustomobject]@{ ok=$false; now=''; error=$_.Exception.Message }
  }
}
Write-Output (ConvertTo-Json -InputObject @($res) -Compress -Depth 4)
`
  )
}

/**
 * The script is too long for a command line (the mixer's and the device code are compiled with it), so a
 * short bootstrap reads it from stdin (base64, UTF-8) and runs it.
 */
const BOOTSTRAP = "$ErrorActionPreference='Stop'; $b=[Console]::In.ReadToEnd(); & ([scriptblock]::Create([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($b.Trim()))))"

function runScript(ps: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(BOOTSTRAP, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d: string) => (out += d))
    child.stderr.on('data', (d: string) => (err += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (timedOut) reject(new Error(`PowerShell did not finish in ${Math.round(timeoutMs / 1000)} s and was stopped`))
      else if (code !== 0) reject(new Error(`PowerShell ended with exit code ${String(code)}: ${err.trim().replace(/\s+/g, ' ').slice(0, 400) || 'nothing on stderr'}`))
      else resolve(out)
    })
    child.stdin.on('error', () => undefined) // the close handler reports how it ended
    child.stdin.end(`${Buffer.from(ps, 'utf8').toString('base64')}
`)
  })
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v !== null && typeof v === 'object' ? [v] : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function devicesOf(v: unknown): AppOutDevice[] {
  const out: AppOutDevice[] = []
  for (const d of asList(v) as Record<string, unknown>[]) {
    const id = str(d['id'])
    if (id === '') continue
    out.push({ id, name: str(d['name']) !== '' ? str(d['name']) : id })
  }
  return out
}

/** Reads the answer of the read script. Exported for the tests. */
export function parseReading(out: string, build: number): AppOutReading {
  let raw: unknown
  try {
    raw = JSON.parse(out.trim())
  } catch (err) {
    throw new Error(t('appout.err.badAnswer', { error: (err as Error).message }), { cause: err })
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(t('appout.err.badAnswer', { error: 'not an object' }))
  const r = raw as Record<string, unknown>
  const ok = r['ok'] === true
  const variant = r['variant'] === 'current' ? 'current' : 'downlevel'
  const apps: AppOutReadApp[] = []
  for (const a of asList(r['apps']) as Record<string, unknown>[]) {
    const exe = str(a['exe']).toLowerCase()
    if (exe === '' || typeof a['pid'] !== 'number') continue
    const output = unpackDeviceId(str(a['output']))
    const input = unpackDeviceId(str(a['input']))
    apps.push({
      pid: a['pid'],
      exe,
      name: str(a['name']) !== '' ? str(a['name']) : exe,
      playing: a['playing'] === true,
      output: output === '' ? null : output,
      input: input === '' ? null : input,
      error: str(a['error']) !== '' ? str(a['error']) : null
    })
  }
  return {
    support: ok ? { ok: true, variant } : { ok: false, reason: t('appout.err.unsupportedBuild', { build: String(build), detail: str(r['problem']) || '-' }) },
    outputs: devicesOf(r['outputs']),
    inputs: devicesOf(r['inputs']),
    apps
  }
}

/** Reads the answer of the set script. Exported for the tests. */
export function parseSetResults(out: string, requests: readonly AppOutSetRequest[]): AppOutSetResult[] {
  let raw: unknown
  try {
    raw = JSON.parse(out.trim())
  } catch (err) {
    throw new Error(t('appout.err.badAnswer', { error: (err as Error).message }), { cause: err })
  }
  const list = asList(raw) as Record<string, unknown>[]
  if (list.length !== requests.length) throw new Error(t('appout.err.badAnswer', { error: `${list.length} answers for ${requests.length} changes` }))
  return requests.map((q, i) => {
    const a = list[i] as Record<string, unknown>
    if (a['ok'] !== true) {
      const e = str(a['error'])
      return { exe: q.exe, flow: q.flow, ok: false, error: e.includes('NOTCONNECTED') ? t('appout.err.notConnected') : e || t('appout.err.noAnswer') }
    }
    const now = unpackDeviceId(str(a['now']))
    if (!sameDevice(now === '' ? null : now, q.id)) return { exe: q.exe, flow: q.flow, ok: false, error: t('appout.err.notKept') }
    return { exe: q.exe, flow: q.flow, ok: true, error: null }
  })
}

export class PowerShellAppOutBackend implements AppOutBackend {
  private readonly windowsBuild: number
  constructor(private readonly timeoutMs = 30000, release: string = os.release()) {
    this.windowsBuild = process.platform === 'win32' ? buildOf(release) : 0
  }

  build(): number {
    return this.windowsBuild
  }

  private unsupported(): string | null {
    if (process.platform !== 'win32') return t('appout.err.windowsOnly')
    if (!buildSupported(this.windowsBuild)) return t('appout.err.tooOld', { build: String(this.windowsBuild) })
    return null
  }

  async read(): Promise<AppOutReading> {
    const reason = this.unsupported()
    if (reason !== null) return { support: { ok: false, reason }, outputs: [], inputs: [], apps: [] }
    return parseReading(await this.run(script('read', { first: preferredVariant(this.windowsBuild) })), this.windowsBuild)
  }

  async set(requests: readonly AppOutSetRequest[]): Promise<AppOutSetResult[]> {
    if (requests.length === 0) return []
    const reason = this.unsupported()
    if (reason !== null) throw new Error(reason)
    const items = requests.map((q) => ({ pid: q.pid, flow: q.flow === 'output' ? 0 : 1, id: q.id ?? '', long: q.id === null ? '' : packDeviceId(q.id, q.flow) }))
    return parseSetResults(await this.run(script('set', { first: preferredVariant(this.windowsBuild), items })), requests)
  }

  private async run(ps: string): Promise<string> {
    try {
      return await runScript(ps, this.timeoutMs)
    } catch (err) {
      throw new Error(t('appout.err.run', { error: (err as Error).message }), { cause: err })
    }
  }
}

// ---- in memory: safe mode and the tests ---------------------------------------------------------------

export const SAMPLE_APPOUT_OUTPUTS: AppOutDevice[] = [
  { id: '{0.0.0.00000000}.{sample-speakers}', name: 'Speakers (Realtek(R) Audio)' },
  { id: '{0.0.0.00000000}.{sample-headset}', name: 'Headset Earphone (HyperX Cloud II)' },
  { id: '{0.0.0.00000000}.{sample-monitor}', name: 'LG ULTRAGEAR (NVIDIA High Definition Audio)' }
]
export const SAMPLE_APPOUT_INPUTS: AppOutDevice[] = [
  { id: '{0.0.1.00000000}.{sample-headset-mic}', name: 'Headset Microphone (HyperX Cloud II)' },
  { id: '{0.0.1.00000000}.{sample-webcam-mic}', name: 'Microphone (C920 HD Pro Webcam)' }
]

export function sampleAppOutApps(): AppOutReadApp[] {
  return [
    { pid: 4100, exe: 'discord.exe', name: 'Discord', playing: true, output: '{0.0.0.00000000}.{sample-headset}', input: null, error: null },
    { pid: 4200, exe: 'spotify.exe', name: 'Spotify', playing: true, output: null, input: null, error: null },
    { pid: 4300, exe: 'chrome.exe', name: 'Google Chrome', playing: false, output: null, input: null, error: null },
    { pid: 4400, exe: 'cs2.exe', name: 'Counter-Strike 2', playing: false, output: null, input: null, error: null }
  ]
}

export class MemoryAppOutBackend implements AppOutBackend {
  outputs: AppOutDevice[]
  inputs: AppOutDevice[]
  apps: AppOutReadApp[]
  calls: string[] = []
  /** A sentence: the reading says "not supported" with it. */
  unsupported: string | null = null
  /** exe -> a sentence: setting that app fails with it. */
  failFor = new Map<string, string>()
  /** exe set: Windows "does not keep" the change (the read-back differs). */
  ignoreFor = new Set<string>()

  constructor(
    private readonly windowsBuild = 26100,
    apps: AppOutReadApp[] = sampleAppOutApps(),
    outputs: AppOutDevice[] = SAMPLE_APPOUT_OUTPUTS,
    inputs: AppOutDevice[] = SAMPLE_APPOUT_INPUTS
  ) {
    this.apps = apps.map((a) => ({ ...a }))
    this.outputs = outputs.map((d) => ({ ...d }))
    this.inputs = inputs.map((d) => ({ ...d }))
  }

  build(): number {
    return this.windowsBuild
  }

  async read(): Promise<AppOutReading> {
    if (this.unsupported !== null) return { support: { ok: false, reason: this.unsupported }, outputs: [], inputs: [], apps: [] }
    return {
      support: { ok: true, variant: preferredVariant(this.windowsBuild) },
      outputs: this.outputs.map((d) => ({ ...d })),
      inputs: this.inputs.map((d) => ({ ...d })),
      apps: this.apps.map((a) => ({ ...a }))
    }
  }

  async set(requests: readonly AppOutSetRequest[]): Promise<AppOutSetResult[]> {
    if (this.unsupported !== null) throw new Error(this.unsupported)
    return requests.map((q) => {
      const app = this.apps.find((a) => a.pid === q.pid && a.exe === q.exe)
      if (!app) return { exe: q.exe, flow: q.flow, ok: false, error: t('appout.err.notRunning') }
      const fail = this.failFor.get(q.exe)
      if (fail !== undefined) return { exe: q.exe, flow: q.flow, ok: false, error: fail }
      const list = q.flow === 'output' ? this.outputs : this.inputs
      if (q.id !== null && !list.some((d) => sameDevice(d.id, q.id))) return { exe: q.exe, flow: q.flow, ok: false, error: t('appout.err.notConnected') }
      this.calls.push(`${q.exe} ${q.flow} ${q.id === null ? 'Default' : (list.find((d) => sameDevice(d.id, q.id))?.name ?? q.id)}`)
      if (this.ignoreFor.has(q.exe)) return { exe: q.exe, flow: q.flow, ok: false, error: t('appout.err.notKept') }
      if (q.flow === 'output') app.output = q.id
      else app.input = q.id
      return { exe: q.exe, flow: q.flow, ok: true, error: null }
    })
  }
}

/** VIZOR_APPOUT_FAKE=<file> in safe mode: the apps and devices live in that JSON file (probes and screenshots). */
export class FileAppOutBackend implements AppOutBackend {
  constructor(private readonly file: string) {}

  private load(): MemoryAppOutBackend {
    const f = JSON.parse(fs.readFileSync(this.file, 'utf8')) as { build?: number; unsupported?: string; apps?: AppOutReadApp[]; outputs?: AppOutDevice[]; inputs?: AppOutDevice[] }
    const m = new MemoryAppOutBackend(f.build ?? 26100, f.apps ?? sampleAppOutApps(), f.outputs ?? SAMPLE_APPOUT_OUTPUTS, f.inputs ?? SAMPLE_APPOUT_INPUTS)
    m.unsupported = f.unsupported ?? null
    return m
  }

  build(): number {
    return this.load().build()
  }

  read(): Promise<AppOutReading> {
    return this.load().read()
  }

  async set(requests: readonly AppOutSetRequest[]): Promise<AppOutSetResult[]> {
    const m = this.load()
    const r = await m.set(requests)
    const f = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, unknown>
    fs.writeFileSync(this.file, JSON.stringify({ ...f, apps: m.apps }, null, 2))
    return r
  }
}
