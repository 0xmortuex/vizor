/**
 * profaudio: Windows' default playback device ("output device"), for game profiles.
 *
 * Vizor had no way to change the default device: the mixer only reads the endpoints to find their
 * sessions and says so ("never a device's default"). Windows has no documented API for it either. Every
 * tool that does it (the Sound control panel itself, EarTrumpet, SoundSwitch, AudioDeviceCmdlets) uses
 * the undocumented but stable IPolicyConfig COM interface (CPolicyConfigClient), unchanged since
 * Windows 7. This file uses it the same way the mixer reaches Core Audio: plain PowerShell with a little
 * inline C# (Add-Type). Nothing is downloaded or bundled.
 *
 * Narrow on purpose:
 *  - It lists the ACTIVE playback endpoints (id + friendly name) and the default for each role.
 *  - It sets ONE role's default to ONE listed device, then reads the default back and raises when
 *    Windows did not switch. A device that is not connected is refused before anything is changed.
 *  - Nothing else about a device is ever changed (no volume, format, visibility or property).
 *
 * The game profile switches the "console" and "multimedia" roles (what "Set as default device" in the
 * Sound settings does); the communications device is left alone. What each role had is kept by the
 * profile engine and set back exactly when the game closes or after a crash.
 *
 * Safe mode and the tests use `MemoryOutputDeviceBackend`: the real default device is never touched.
 */
import { runFile } from '../exec'
import { t } from '../i18n'
import type { OutputDeviceList, OutputDevicesState, OutputRole, PlaybackDevice } from '../../shared/profiles'

export interface OutputDeviceBackend {
  /** The connected playback devices and the default of each role. Raises when they cannot be read. */
  list(): Promise<OutputDeviceList>
  /** Make `id` the default for `role`. Raises (nothing changed) when the device is not connected, or when Windows did not switch. */
  setDefault(id: string, role: OutputRole): Promise<void>
}

const ROLE_NUMBER: Record<OutputRole, number> = { console: 0, multimedia: 1, communications: 2 }

// ---- the PowerShell + C# backend ----------------------------------------------------------------

const CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class OutRow { public string Id; public string Name; }

[StructLayout(LayoutKind.Sequential)] public struct PropKey { public Guid fmtid; public int pid; }
[StructLayout(LayoutKind.Explicit)] public struct PropVar {
  [FieldOffset(0)] public ushort vt;
  [FieldOffset(8)] public IntPtr p;
  [FieldOffset(16)] public long pad;
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] public class OutEnumeratorCom { }
[ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] public class OutPolicyConfigCom { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IOutEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IOutCollection devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IOutDevice endpoint);
  [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IOutDevice device);
  [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
  [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
}
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IOutCollection {
  [PreserveSig] int GetCount(out int count);
  [PreserveSig] int Item(int index, out IOutDevice device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IOutDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
  [PreserveSig] int OpenPropertyStore(int access, out IOutPropertyStore properties);
  [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  [PreserveSig] int GetState(out int state);
}
[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IOutPropertyStore {
  [PreserveSig] int GetCount(out int count);
  [PreserveSig] int GetAt(int index, out PropKey key);
  [PreserveSig] int GetValue(ref PropKey key, out PropVar value);
  [PreserveSig] int SetValue(ref PropKey key, ref PropVar value);
  [PreserveSig] int Commit();
}
// IPolicyConfig (Windows 7 and later). Only SetDefaultEndpoint is called; the methods before it are
// declared so the vtable slots line up.
[ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IOutPolicyConfig {
  [PreserveSig] int GetMixFormat([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr format);
  [PreserveSig] int GetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id, int isDefault, IntPtr format);
  [PreserveSig] int ResetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id);
  [PreserveSig] int SetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr endpointFormat, IntPtr mixFormat);
  [PreserveSig] int GetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string id, int isDefault, IntPtr defaultPeriod, IntPtr minimumPeriod);
  [PreserveSig] int SetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr period);
  [PreserveSig] int GetShareMode([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr mode);
  [PreserveSig] int SetShareMode([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr mode);
  [PreserveSig] int GetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string id, int fxStore, IntPtr key, IntPtr value);
  [PreserveSig] int SetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string id, int fxStore, IntPtr key, IntPtr value);
  [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
  [PreserveSig] int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string id, int visible);
}

public static class OutDevices {
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVar pv);
  static void Check(int hr, string what) { if (hr < 0) throw new InvalidOperationException(what + " failed (0x" + hr.ToString("X8") + ")"); }
  static IOutEnumerator Enumerator() { return (IOutEnumerator)(new OutEnumeratorCom()); }

  static string NameOf(IOutDevice d) {
    IOutPropertyStore store;
    if (d.OpenPropertyStore(0, out store) < 0 || store == null) return "";
    var key = new PropKey(); key.fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); key.pid = 14;
    PropVar v;
    if (store.GetValue(ref key, out v) < 0) return "";
    string name = v.vt == 31 && v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : "";
    PropVariantClear(ref v);
    return name ?? "";
  }

  public static List<OutRow> List() {
    var rows = new List<OutRow>();
    IOutCollection devs;
    Check(Enumerator().EnumAudioEndpoints(0, 1, out devs), "Listing the playback devices");
    int n; Check(devs.GetCount(out n), "Counting the playback devices");
    for (int i = 0; i < n; i++) {
      IOutDevice d; if (devs.Item(i, out d) < 0) continue;
      string id; if (d.GetId(out id) < 0 || id == null) continue;
      var r = new OutRow(); r.Id = id; r.Name = NameOf(d);
      rows.Add(r);
    }
    return rows;
  }

  /** The default device of one role, or "" when there is none. */
  public static string DefaultOf(int role) {
    IOutDevice d;
    if (Enumerator().GetDefaultAudioEndpoint(0, role, out d) < 0 || d == null) return "";
    string id; if (d.GetId(out id) < 0 || id == null) return "";
    return id;
  }

  /** 1 = switched and read back, 0 = the device is not a connected playback device (nothing changed). */
  public static int SetDefault(string id, int role) {
    bool listed = false;
    foreach (var r in List()) if (r.Id == id) { listed = true; break; }
    if (!listed) return 0;
    var policy = (IOutPolicyConfig)(new OutPolicyConfigCom());
    Check(policy.SetDefaultEndpoint(id, role), "Setting the default playback device");
    if (DefaultOf(role) != id) throw new InvalidOperationException("Windows did not switch the default playback device.");
    return 1;
  }
}
`

function script(op: 'list' | 'set', arg: object | null): string {
  const b64 = Buffer.from(JSON.stringify(arg ?? {}), 'utf8').toString('base64')
  const common = `$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${CSHARP}
'@
$arg = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')) | ConvertFrom-Json
`
  if (op === 'list') {
    return (
      common +
      `$rows = @([OutDevices]::List() | ForEach-Object { [pscustomobject]@{ id=$_.Id; name=$_.Name } })
$out = [pscustomobject]@{ devices=$rows; console=[OutDevices]::DefaultOf(0); multimedia=[OutDevices]::DefaultOf(1); communications=[OutDevices]::DefaultOf(2) }
Write-Output (ConvertTo-Json -InputObject $out -Compress -Depth 4)
`
    )
  }
  return (
    common +
    `$r = [OutDevices]::SetDefault([string]$arg.id, [int]$arg.role)
Write-Output ('{"found":' + $(if ($r -eq 1) { 'true' } else { 'false' }) + '}')
`
  )
}

function encoded(ps: string): string[] {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')]
}

const idOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** Reads the answer of the list script. Exported for the tests. */
export function parseOutputList(out: string): OutputDeviceList {
  let raw: unknown
  try {
    raw = JSON.parse(out.trim())
  } catch (err) {
    throw new Error(t('profiles.out.err.badAnswer', { error: (err as Error).message }), { cause: err })
  }
  if (typeof raw !== 'object' || raw === null) throw new Error(t('profiles.out.err.badAnswer', { error: 'not an object' }))
  const r = raw as Record<string, unknown>
  const list = Array.isArray(r['devices']) ? (r['devices'] as unknown[]) : r['devices'] && typeof r['devices'] === 'object' ? [r['devices']] : []
  const devices: PlaybackDevice[] = []
  for (const d of list as Record<string, unknown>[]) {
    if (typeof d['id'] !== 'string' || d['id'] === '') continue
    devices.push({ id: d['id'], name: typeof d['name'] === 'string' && d['name'] !== '' ? d['name'] : d['id'] })
  }
  return { devices, console: idOrNull(r['console']), multimedia: idOrNull(r['multimedia']), communications: idOrNull(r['communications']) }
}

export class PowerShellOutputDeviceBackend implements OutputDeviceBackend {
  constructor(private readonly timeoutMs = 25000) {}

  async list(): Promise<OutputDeviceList> {
    if (process.platform !== 'win32') throw new Error(t('profiles.out.err.windowsOnly'))
    return parseOutputList(await this.run(script('list', null)))
  }

  async setDefault(id: string, role: OutputRole): Promise<void> {
    if (process.platform !== 'win32') throw new Error(t('profiles.out.err.windowsOnly'))
    const out = await this.run(script('set', { id, role: ROLE_NUMBER[role] }))
    const m = /"found"\s*:\s*(true|false)/.exec(out)
    if (!m) throw new Error(t('profiles.out.err.notConfirmed', { answer: out.trim().slice(0, 120) }))
    if (m[1] !== 'true') throw new Error(t('profiles.out.err.notConnected', { name: id }))
  }

  private async run(ps: string): Promise<string> {
    try {
      const { stdout } = await runFile('powershell.exe', encoded(ps), this.timeoutMs)
      return stdout
    } catch (err) {
      throw new Error(t('profiles.out.err.run', { error: (err as Error).message }), { cause: err })
    }
  }
}

// ---- in memory: safe mode and the tests ------------------------------------------------------------

/** Sample devices for safe mode (screenshots and probes). */
export const SAMPLE_OUTPUT_DEVICES: PlaybackDevice[] = [
  { id: '{0.0.0.00000000}.{sample-speakers}', name: 'Speakers (Realtek(R) Audio)' },
  { id: '{0.0.0.00000000}.{sample-headset}', name: 'Headset Earphone (HyperX Cloud II)' },
  { id: '{0.0.0.00000000}.{sample-monitor}', name: 'LG ULTRAGEAR (NVIDIA High Definition Audio)' }
]

export class MemoryOutputDeviceBackend implements OutputDeviceBackend {
  devices: PlaybackDevice[]
  defaults: Record<OutputRole, string | null>
  calls: string[] = []
  /** A sentence: `list` and `setDefault` raise it (a PC where the devices cannot be read). */
  failWith: string | null = null

  constructor(devices: PlaybackDevice[] = SAMPLE_OUTPUT_DEVICES, defaultId: string | null = devices[0]?.id ?? null) {
    this.devices = devices.map((d) => ({ ...d }))
    this.defaults = { console: defaultId, multimedia: defaultId, communications: defaultId }
  }

  async list(): Promise<OutputDeviceList> {
    if (this.failWith !== null) throw new Error(this.failWith)
    return { devices: this.devices.map((d) => ({ ...d })), ...this.defaults }
  }

  async setDefault(id: string, role: OutputRole): Promise<void> {
    if (this.failWith !== null) throw new Error(this.failWith)
    const d = this.devices.find((x) => x.id === id)
    if (!d) throw new Error(t('profiles.out.err.notConnected', { name: id }))
    this.defaults[role] = id
    this.calls.push(`${role} ${d.name}`)
  }
}

/** What the page reads. A list that cannot be read is said in `problem` (the page shows it); nothing else is hidden. */
export async function outputDevicesState(backend: OutputDeviceBackend, safeMode: boolean): Promise<OutputDevicesState> {
  try {
    const list = await backend.list()
    return { devices: list.devices, defaultId: list.console, problem: null, safeMode }
  } catch (err) {
    return { devices: [], defaultId: null, problem: (err as Error).message, safeMode }
  }
}
