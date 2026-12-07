/**
 * limiter: how the loudness limiter reads levels and sets volumes. One interface, the real implementation and
 * an in-memory one (safe mode and the tests).
 *
 * The real one is ONE long-lived PowerShell process (started when the limiter or the cap is switched on,
 * ended when both are off or Vizor quits): it compiles the mixer's Core Audio declarations (mixer/backend.ts)
 * plus a few more, then answers one line per request on stdin/stdout. No PowerShell starts per reading.
 *  - poll: every app session (system sounds excepted) with its volume, mute and peak (IAudioMeterInformation),
 *    and the default playback device's master volume (IAudioEndpointVolume). The session list itself is
 *    refreshed about once a second inside the process; the meters are read on every poll.
 *  - set: ONE session's own volume (ISimpleAudioVolume). Never its mute, never another setting.
 *  - ep: ONE playback device's master volume (the max volume cap).
 * Session ids go over the pipe base64-encoded, so any program path survives the console code page.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { MIXER_CSHARP } from '../mixer/backend'
import { t } from '../i18n'

export interface LimiterSessionReading {
  id: string
  pid: number
  exe: string
  name: string
  /** The session's own volume, 0..1. */
  volume: number
  muted: boolean
  /** The session's peak meter, 0..1 (after the session volume). */
  peak: number
}

export interface LimiterEndpointReading {
  id: string
  /** The master volume, 0..1. */
  volume: number
}

export interface LimiterReading {
  sessions: LimiterSessionReading[]
  /** The default playback device (console role), or null when there is none. */
  endpoint: LimiterEndpointReading | null
}

export interface LimiterBackend {
  poll(): Promise<LimiterReading>
  /** Set one session's volume. False when the session is gone (apps exit; not an error). */
  setSession(id: string, volume: number): Promise<boolean>
  /** Set one playback device's master volume. False when the device is gone. */
  setEndpoint(id: string, volume: number): Promise<boolean>
  /** End the reader process (if any). */
  close(): Promise<void>
}

// ---- the C# reader ---------------------------------------------------------------------------------------

const LIMITER_CSHARP = String.raw`
[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioMeterInformation {
  [PreserveSig] int GetPeakValue(out float peak);
  [PreserveSig] int GetMeteringChannelCount(out int count);
  [PreserveSig] int GetChannelsPeakValues(int count, IntPtr values);
  [PreserveSig] int QueryHardwareSupport(out int mask);
}
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioEndpointVolume {
  [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
  [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
  [PreserveSig] int GetChannelCount(out int count);
  [PreserveSig] int SetMasterVolumeLevel(float levelDb, ref Guid ctx);
  [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
  [PreserveSig] int GetMasterVolumeLevel(out float levelDb);
  [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
}

public class LimSession { public string Id; public int Pid; public string Exe; public string Name; public IAudioSessionControl2 Ctl; public ISimpleAudioVolume Vol; public IAudioMeterInformation Meter; }

public static class LimiterHost {
  static List<LimSession> cache = new List<LimSession>();
  static int ticks = 0;
  static Guid Ctx = new Guid("6F1C2B9E-3A57-4C1D-9E2B-7A4F0D8C5B31");
  static Guid EpIid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
  static Dictionary<int, string[]> names = new Dictionary<int, string[]>();

  static void Check(int hr, string what) { if (hr < 0) throw new InvalidOperationException(what + " failed (0x" + hr.ToString("X8") + ")"); }
  static string Esc(string s) {
    var b = new StringBuilder();
    foreach (char c in s ?? "") {
      if (c == '"' || c == '\\') b.Append('\\').Append(c);
      else if (c < 0x20) b.Append("\\u").Append(((int)c).ToString("x4"));
      else b.Append(c);
    }
    return b.ToString();
  }
  static string Num(double d) { return d.ToString("0.######", CultureInfo.InvariantCulture); }
  static IMMDeviceEnumerator En() { return (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom()); }

  static string[] NameOf(int pid) {
    string[] n;
    if (names.TryGetValue(pid, out n)) return n;
    n = new string[] { "", "" };
    try { var p = Process.GetProcessById(pid); n[0] = p.ProcessName.ToLowerInvariant() + ".exe"; n[1] = p.ProcessName; } catch (Exception) { }
    names[pid] = n;
    return n;
  }

  static void Refresh() {
    var fresh = new List<LimSession>();
    var seen = new HashSet<string>();
    IMMDeviceCollection devs;
    Check(En().EnumAudioEndpoints(0, 1, out devs), "Listing the playback devices");
    int n; Check(devs.GetCount(out n), "Counting the playback devices");
    Guid iid = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
    for (int i = 0; i < n; i++) {
      IMMDevice d; if (devs.Item(i, out d) < 0) continue;
      object o; if (d.Activate(ref iid, 23, IntPtr.Zero, out o) < 0) continue;
      var mgr = (IAudioSessionManager2)o;
      IAudioSessionEnumerator se; if (mgr.GetSessionEnumerator(out se) < 0) continue;
      int c; if (se.GetCount(out c) < 0) continue;
      for (int j = 0; j < c; j++) {
        IAudioSessionControl2 s; if (se.GetSession(j, out s) < 0) continue;
        int state; if (s.GetState(out state) < 0 || state == 2) continue;
        if (s.IsSystemSoundsSession() == 0) continue;
        string id; if (s.GetSessionInstanceIdentifier(out id) < 0 || String.IsNullOrEmpty(id) || !seen.Add(id)) continue;
        var r = new LimSession();
        r.Id = id; r.Ctl = s; r.Vol = (ISimpleAudioVolume)s; r.Meter = (IAudioMeterInformation)s;
        uint pid = 0; s.GetProcessId(out pid); r.Pid = (int)pid;
        var nm = pid != 0 ? NameOf((int)pid) : new string[] { "", "" };
        r.Exe = nm[0]; r.Name = nm[1];
        string dn; if (r.Name == "" && s.GetDisplayName(out dn) >= 0 && !String.IsNullOrEmpty(dn) && dn[0] != '@') r.Name = dn;
        fresh.Add(r);
      }
    }
    cache = fresh;
    if (names.Count > 500) names.Clear();
  }

  static string Poll() {
    if (ticks % 20 == 0) Refresh();
    ticks++;
    var b = new StringBuilder("{\"s\":[");
    bool first = true;
    bool stale = false;
    foreach (var r in cache) {
      int state; if (r.Ctl.GetState(out state) < 0 || state == 2) { stale = true; continue; }
      float v; bool m; float p;
      if (r.Vol.GetMasterVolume(out v) < 0 || r.Vol.GetMute(out m) < 0 || r.Meter.GetPeakValue(out p) < 0) { stale = true; continue; }
      if (!first) b.Append(',');
      first = false;
      b.Append("{\"id\":\"").Append(Esc(r.Id)).Append("\",\"pid\":").Append(r.Pid).Append(",\"exe\":\"").Append(Esc(r.Exe)).Append("\",\"name\":\"").Append(Esc(r.Name));
      b.Append("\",\"v\":").Append(Num(v)).Append(",\"m\":").Append(m ? "true" : "false").Append(",\"p\":").Append(Num(p)).Append('}');
    }
    if (stale) ticks = 0;
    b.Append("],\"e\":");
    IMMDevice d;
    if (En().GetDefaultAudioEndpoint(0, 0, out d) < 0 || d == null) b.Append("null");
    else {
      string id; Check(d.GetId(out id), "Reading the playback device id");
      object o; Check(d.Activate(ref EpIid, 23, IntPtr.Zero, out o), "Opening the master volume");
      float lv; Check(((IAudioEndpointVolume)o).GetMasterVolumeLevelScalar(out lv), "Reading the master volume");
      b.Append("{\"id\":\"").Append(Esc(id)).Append("\",\"v\":").Append(Num(lv)).Append('}');
    }
    b.Append('}');
    return b.ToString();
  }

  static string SetSession(string id, float volume) {
    for (int pass = 0; pass < 2; pass++) {
      foreach (var r in cache) {
        if (r.Id != id) continue;
        int state; if (r.Ctl.GetState(out state) < 0 || state == 2) return "{\"found\":false}";
        Check(r.Vol.SetMasterVolume(volume, ref Ctx), "Setting the app volume");
        return "{\"found\":true}";
      }
      Refresh();
    }
    return "{\"found\":false}";
  }

  static string SetEndpoint(string id, float volume) {
    IMMDevice d;
    if (En().GetDevice(id, out d) < 0 || d == null) return "{\"found\":false}";
    int st; if (d.GetState(out st) < 0 || st != 1) return "{\"found\":false}";
    object o; Check(d.Activate(ref EpIid, 23, IntPtr.Zero, out o), "Opening the master volume");
    Check(((IAudioEndpointVolume)o).SetMasterVolumeLevelScalar(volume, ref Ctx), "Setting the master volume");
    return "{\"found\":true}";
  }

  static string Arg(string b64) { return Encoding.UTF8.GetString(Convert.FromBase64String(b64)); }

  public static void Serve() {
    var input = Console.In;
    var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    output.AutoFlush = true;
    output.WriteLine("{\"hello\":1}");
    string line;
    while ((line = input.ReadLine()) != null) {
      string answer;
      try {
        var parts = line.Trim().Split(' ');
        if (parts[0] == "quit") break;
        if (parts[0] == "poll") answer = Poll();
        else if (parts[0] == "set" && parts.Length == 3) answer = SetSession(Arg(parts[2]), Single.Parse(parts[1], CultureInfo.InvariantCulture));
        else if (parts[0] == "ep" && parts.Length == 3) answer = SetEndpoint(Arg(parts[2]), Single.Parse(parts[1], CultureInfo.InvariantCulture));
        else answer = "{\"error\":\"unknown command\"}";
      } catch (Exception ex) {
        answer = "{\"error\":\"" + Esc(ex.Message) + "\"}";
      }
      output.WriteLine(answer);
    }
  }
}
`

/** The whole C# source: extra usings, the mixer's declarations, the reader. */
export function limiterCSharp(): string {
  return `using System.Text;\nusing System.Globalization;\nusing System.IO;\n${MIXER_CSHARP}\n${LIMITER_CSHARP}`
}

/**
 * The bootstrap is short (the -EncodedCommand line has a length limit): it reads the C# source as one
 * base64 line from stdin, compiles it and hands stdin/stdout to the reader.
 */
const BOOTSTRAP = `$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$src = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String([Console]::In.ReadLine()))
Add-Type -TypeDefinition $src
[LimiterHost]::Serve()
`

function encoded(ps: string): string[] {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')]
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/** Reads one poll answer. Exported for the tests. */
export function parsePollLine(line: string): LimiterReading {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch (err) {
    throw new Error(t('limiter.err.badAnswer', { error: (err as Error).message }), { cause: err })
  }
  if (!isRec(raw)) throw new Error(t('limiter.err.badAnswer', { error: 'not an object' }))
  if (typeof raw['error'] === 'string') throw new Error(raw['error'])
  if (!Array.isArray(raw['s'])) throw new Error(t('limiter.err.badAnswer', { error: 'no session list' }))
  const sessions: LimiterSessionReading[] = []
  for (const r of raw['s'] as unknown[]) {
    if (!isRec(r) || typeof r['id'] !== 'string' || typeof r['v'] !== 'number' || typeof r['p'] !== 'number') continue
    sessions.push({
      id: r['id'],
      pid: typeof r['pid'] === 'number' ? r['pid'] : 0,
      exe: typeof r['exe'] === 'string' ? r['exe'].toLowerCase() : '',
      name: typeof r['name'] === 'string' ? r['name'] : '',
      volume: clamp01(r['v']),
      muted: r['m'] === true,
      peak: clamp01(r['p'])
    })
  }
  const e = raw['e']
  const endpoint = isRec(e) && typeof e['id'] === 'string' && typeof e['v'] === 'number' ? { id: e['id'], volume: clamp01(e['v']) } : null
  return { sessions, endpoint }
}

function parseFound(line: string): boolean {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch (err) {
    throw new Error(t('limiter.err.badAnswer', { error: (err as Error).message }), { cause: err })
  }
  if (isRec(raw) && typeof raw['error'] === 'string') throw new Error(raw['error'])
  if (!isRec(raw) || typeof raw['found'] !== 'boolean') throw new Error(t('limiter.err.badAnswer', { error: line.slice(0, 120) }))
  return raw['found']
}

interface Pending {
  resolve: (line: string) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

export interface PowerShellLimiterOptions {
  log: (line: string) => void
  /** The first answer includes compiling the C#: give it time. */
  startupTimeoutMs?: number
  requestTimeoutMs?: number
}

export class PowerShellLimiterBackend implements LimiterBackend {
  private child: ChildProcess | null = null
  private ready: Promise<void> | null = null
  private queue: Pending[] = []
  private buf = ''
  private exitWhy: string | null = null

  constructor(private readonly o: PowerShellLimiterOptions) {}

  private start(): Promise<void> {
    if (this.ready) return this.ready
    if (process.platform !== 'win32') return Promise.reject(new Error(t('limiter.err.windowsOnly')))
    const child = spawn('powershell.exe', encoded(BOOTSTRAP), { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    this.buf = ''
    this.exitWhy = null
    let errText = ''
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      this.buf += chunk
      let nl = this.buf.indexOf('\n')
      while (nl >= 0) {
        const line = this.buf.slice(0, nl).trim()
        this.buf = this.buf.slice(nl + 1)
        if (line !== '') this.onLine(line)
        nl = this.buf.indexOf('\n')
      }
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      errText = (errText + chunk).slice(-2000)
    })
    child.stdin?.on('error', (err: Error) => this.o.log(`limiter reader: stdin error: ${err.message}`))
    const onEnd = (why: string): void => {
      if (this.child !== child) return
      this.child = null
      this.ready = null
      const detail = errText.trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 400)
      this.exitWhy = detail !== '' ? `${why}: ${detail}` : why
      this.o.log(`limiter reader: ended (${this.exitWhy})`)
      for (const p of this.queue.splice(0)) {
        clearTimeout(p.timer)
        p.reject(new Error(t('limiter.err.readerStopped', { why: this.exitWhy })))
      }
    }
    child.on('error', (err) => onEnd(err.message))
    child.on('exit', (code, signal) => onEnd(signal ? `signal ${signal}` : `exit code ${String(code)}`))
    this.o.log(`limiter reader: started (pid ${child.pid ?? '?'})`)
    child.stdin?.write(`${Buffer.from(limiterCSharp(), 'utf8').toString('base64')}\n`)
    // The reader says hello once the C# is compiled.
    this.ready = this.expect(this.o.startupTimeoutMs ?? 30000, 'hello').then((line) => {
      if (!line.includes('"hello"')) throw new Error(t('limiter.err.badAnswer', { error: line.slice(0, 120) }))
    })
    this.ready.catch(() => this.kill())
    return this.ready
  }

  private onLine(line: string): void {
    const p = this.queue.shift()
    if (!p) {
      this.o.log(`limiter reader: unexpected line: ${line.slice(0, 120)}`)
      return
    }
    clearTimeout(p.timer)
    p.resolve(line)
  }

  /** Waits for the next line (requests are answered in order, one line each). */
  private expect(timeoutMs: number, what: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const p: Pending = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const i = this.queue.indexOf(p)
          if (i >= 0) this.queue.splice(i, 1)
          reject(new Error(t('limiter.err.noAnswer', { what, ms: timeoutMs })))
          // A reader that stopped answering is ended; the next request starts a fresh one.
          this.kill()
        }, timeoutMs)
      }
      this.queue.push(p)
    })
  }

  private async request(cmd: string, what: string): Promise<string> {
    await this.start()
    const child = this.child
    if (!child?.stdin || !child.stdin.writable) throw new Error(t('limiter.err.readerStopped', { why: this.exitWhy ?? '?' }))
    const answer = this.expect(this.o.requestTimeoutMs ?? 5000, what)
    child.stdin.write(`${cmd}\n`)
    return answer
  }

  async poll(): Promise<LimiterReading> {
    return parsePollLine(await this.request('poll', 'poll'))
  }

  async setSession(id: string, volume: number): Promise<boolean> {
    if (!(volume >= 0 && volume <= 1)) throw new Error('A volume must be between 0 and 1.')
    return parseFound(await this.request(`set ${volume.toFixed(6)} ${Buffer.from(id, 'utf8').toString('base64')}`, 'set'))
  }

  async setEndpoint(id: string, volume: number): Promise<boolean> {
    if (!(volume >= 0 && volume <= 1)) throw new Error('A volume must be between 0 and 1.')
    return parseFound(await this.request(`ep ${volume.toFixed(6)} ${Buffer.from(id, 'utf8').toString('base64')}`, 'master volume'))
  }

  private kill(): void {
    const child = this.child
    if (!child) return
    try {
      child.kill()
    } catch (err) {
      this.o.log(`limiter reader: could not be ended: ${(err as Error).message}`)
    }
  }

  async close(): Promise<void> {
    const child = this.child
    if (!child) return
    const exited = new Promise<void>((r) => child.once('exit', () => r()))
    if (child.stdin?.writable) child.stdin.end('quit\n')
    const timer = setTimeout(() => this.kill(), 2000)
    await exited
    clearTimeout(timer)
  }
}

// ---- in memory: safe mode and the tests --------------------------------------------------------------------

export interface MemorySession {
  id: string
  pid: number
  exe: string
  name: string
  volume: number
  muted: boolean
  /** The source level before the session volume (the meter reads source × volume, like Windows). */
  source: number
}

export class MemoryLimiterBackend implements LimiterBackend {
  sessions: MemorySession[]
  endpoint: LimiterEndpointReading | null
  /** Every set, in order: "set <id> <volume>" / "ep <id> <volume>". */
  log: string[] = []
  /** A sentence: every call raises it (a PC where the levels cannot be read). */
  failWith: string | null = null
  closed = 0

  constructor(sessions: MemorySession[] = [], endpoint: LimiterEndpointReading | null = { id: 'speakers', volume: 0.5 }) {
    this.sessions = sessions.map((s) => ({ ...s }))
    this.endpoint = endpoint ? { ...endpoint } : null
  }

  async poll(): Promise<LimiterReading> {
    if (this.failWith !== null) throw new Error(this.failWith)
    return {
      sessions: this.sessions.map((s) => ({ id: s.id, pid: s.pid, exe: s.exe, name: s.name, volume: s.volume, muted: s.muted, peak: Math.min(1, s.source * s.volume) })),
      endpoint: this.endpoint ? { ...this.endpoint } : null
    }
  }

  async setSession(id: string, volume: number): Promise<boolean> {
    if (this.failWith !== null) throw new Error(this.failWith)
    const s = this.sessions.find((x) => x.id === id)
    if (!s) return false
    s.volume = volume
    this.log.push(`set ${id} ${volume.toFixed(3)}`)
    return true
  }

  async setEndpoint(id: string, volume: number): Promise<boolean> {
    if (this.failWith !== null) throw new Error(this.failWith)
    if (!this.endpoint || this.endpoint.id !== id) return false
    this.endpoint.volume = volume
    this.log.push(`ep ${id} ${volume.toFixed(3)}`)
    return true
  }

  async close(): Promise<void> {
    this.closed++
  }

  session(id: string): MemorySession {
    const s = this.sessions.find((x) => x.id === id)
    if (!s) throw new Error(`no session ${id}`)
    return s
  }
}

/** Sample apps for safe mode (screenshots and probes): nothing on the PC is read or changed. The game is "loud", so the limiter has something to show. */
export function sampleLimiterBackend(): MemoryLimiterBackend {
  return new MemoryLimiterBackend(
    [
      { id: 'sample|game', pid: 4100, exe: 'cs2.exe', name: 'Counter-Strike 2', volume: 0.8, muted: false, source: 1 },
      { id: 'sample|discord', pid: 4200, exe: 'discord.exe', name: 'Discord', volume: 0.6, muted: false, source: 0.2 },
      { id: 'sample|browser', pid: 4300, exe: 'chrome.exe', name: 'Google Chrome', volume: 1, muted: false, source: 0 }
    ],
    { id: 'sample-speakers', volume: 0.65 }
  )
}
