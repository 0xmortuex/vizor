/**
 * FPS from PresentMon (Intel's open-source frame tracer). PresentMon reads
 * Windows' own ETW events about presented frames: nothing is injected into
 * the game. It needs admin rights, so the helper runs it (from its own
 * verified copy, see presentmon-gate.ts).
 *
 * Command line: every flag below is listed by `PresentMon-2.6.0-x64.exe --help`.
 * Output: CSV on stdout, one line per presented frame.
 */

import { parseCsvLine } from '../processes/list'

/** Columns of the CSV that matter. FrameTime is PresentMon 2.x, MsBetweenPresents the 1.x name (1.x spells it msBetweenPresents). */
const FRAME_TIME_COLUMNS = ['frametime', 'msbetweenpresents'] as const
/** bound: GPU busy time per frame. GPUBusy is PresentMon 2.x (--v2_metrics); msGPUActive is the 1.x name. */
const GPU_BUSY_COLUMNS = ['gpubusy', 'msgpubusy', 'msgpuactive'] as const // bound
/** bound: the game's CPU work per frame (PresentMon 2.x only). */
const CPU_BUSY_COLUMNS = ['cpubusy', 'mscpubusy'] as const // bound

/** bound: a busy time in ms, null for NA, negative or absurd values. */
function busyMs(raw: string | undefined): number | null {
  const v = Number(raw)
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(v) && v >= 0 && v < 10000 ? v : null
}

/** One presented frame. */
export interface PresentedFrame {
  /** The process that presented it. */
  pid: number
  /** The swap chain (a game can have several; the one that really presents has the most frames). */
  swapChain: string
  /** Time since the previous frame of this swap chain, in ms. */
  ms: number
}

/** One data line of the CSV, usable or not: the diagnostics count every one of them. */
export interface PresentMonRow {
  /** The Application column: the program's image name as PresentMon knows it ("<unknown>" when it could not tell). */
  app: string
  /** Null when the ProcessID column is not a positive number. */
  pid: number | null
  swapChain: string
  /** Null for NA, zero, negative or absurd frame times. */
  ms: number | null
  /** latbadge: the PresentMode column ("Hardware: Independent Flip", ...), null when the CSV has no such column or the cell is empty. */
  presentMode?: string | null
  // bound: begin (absent when the CSV has no such column; null when the cell is NA)
  gpuBusyMs?: number | null
  cpuBusyMs?: number | null
  // bound: end
}

export class PresentMonParser {
  private cols: { frameTime: number; pid: number; swapChain: number; app: number; frameTimeName: string; count: number; presentMode: number; gpuBusy: number; cpuBusy: number } | null = null // latbadge: presentMode; bound: gpuBusy, cpuBusy

  /**
   * Feed one CSV line. Returns the row for a data line, null for the header, for blank lines and
   * for anything before the header (warnings PresentMon may print).
   * Raises when the header is there but lacks the columns this parser needs.
   */
  feedRow(line: string): PresentMonRow | null {
    // A byte order mark or a stray carriage return must not hide the header.
    const text = line.replace(/^\uFEFF/, '').trim()
    if (text === '') return null
    const fields = parseCsvLine(text)
    if (this.cols === null) {
      // The first line that names the Application column is the header; anything before it is noise.
      const lower = fields.map((f) => f.trim().toLowerCase())
      const app = lower.indexOf('application')
      if (app < 0) return null
      const frameTime = FRAME_TIME_COLUMNS.map((n) => lower.indexOf(n)).find((i) => i >= 0) ?? -1
      const pid = lower.indexOf('processid')
      const swapChain = lower.indexOf('swapchainaddress')
      if (frameTime < 0 || pid < 0 || swapChain < 0) {
        const missing = [frameTime < 0 ? 'FrameTime' : '', pid < 0 ? 'ProcessID' : '', swapChain < 0 ? 'SwapChainAddress' : ''].filter((s) => s !== '')
        throw new Error(`PresentMon's CSV header lacks the column(s) ${missing.join(', ')} (header: ${text.slice(0, 200)})`)
      }
      this.cols = { frameTime, pid, swapChain, app, frameTimeName: fields[frameTime] ?? 'FrameTime', count: fields.length, presentMode: lower.indexOf('presentmode'), gpuBusy: firstIndex(lower, GPU_BUSY_COLUMNS), cpuBusy: firstIndex(lower, CPU_BUSY_COLUMNS) } // latbadge: presentMode; bound
      return null
    }
    const msRaw = Number(fields[this.cols.frameTime])
    const pidRaw = Number(fields[this.cols.pid])
    const presentMode = this.cols.presentMode < 0 ? null : (fields[this.cols.presentMode] ?? '').trim() || null // latbadge
    const row: PresentMonRow = {
      app: (fields[this.cols.app] ?? '').trim(),
      pid: Number.isInteger(pidRaw) && pidRaw > 0 ? pidRaw : null,
      swapChain: fields[this.cols.swapChain] ?? '',
      ms: Number.isFinite(msRaw) && msRaw > 0 && msRaw < 10000 ? msRaw : null,
      presentMode // latbadge
    }
    if (this.cols.gpuBusy >= 0) row.gpuBusyMs = busyMs(fields[this.cols.gpuBusy]) // bound
    if (this.cols.cpuBusy >= 0) row.cpuBusyMs = busyMs(fields[this.cols.cpuBusy]) // bound
    return row
  }

  /** The row as a presented frame, null for a line without a usable frame time, PID or swap chain. */
  feed(line: string): PresentedFrame | null {
    const row = this.feedRow(line)
    if (row === null || row.ms === null || row.pid === null || row.swapChain === '') return null
    return { pid: row.pid, swapChain: row.swapChain, ms: row.ms }
  }

  hasHeader(): boolean {
    return this.cols !== null
  }

  /** The header's own spelling of the frame time column ("FrameTime"), null before the header. */
  frameTimeColumn(): string | null {
    return this.cols?.frameTimeName ?? null
  }

  /** latbadge: whether the header has the PresentMode column. */
  hasPresentMode(): boolean {
    return (this.cols?.presentMode ?? -1) >= 0
  }

  // bound: begin
  /** Whether the header has a GPU busy column (GPUBusy / msGPUActive). */
  hasGpuBusy(): boolean {
    return (this.cols?.gpuBusy ?? -1) >= 0
  }

  /** Whether the header has a CPU busy column (CPUBusy). */
  hasCpuBusy(): boolean {
    return (this.cols?.cpuBusy ?? -1) >= 0
  }
  // bound: end

  /** How many columns the header has, 0 before the header. */
  columnCount(): number {
    return this.cols?.count ?? 0
  }
}

/** bound: the index of the first of `names` in the header, -1 when none is there. */
function firstIndex(lower: readonly string[], names: readonly string[]): number {
  return names.map((n) => lower.indexOf(n)).find((i) => i >= 0) ?? -1
}

/** "Game.exe", " game " and "GAME.EXE" are the same program. */
export function normalizeProgramName(name: string): string {
  return name.trim().replace(/\.exe$/i, '').toLowerCase()
}

/** Whether PresentMon's Application value names the program the capture is for (case and .exe do not matter). */
export function sameProgram(application: string, target: string): boolean {
  const a = normalizeProgramName(application)
  return a !== '' && a === normalizeProgramName(target)
}

/** A program name PresentMon may be asked to watch: a file name, never a path or an option. */
export function isSafeExeName(name: string): boolean {
  if (name.length === 0 || name.length > 255 || name.startsWith('-') || !/\.exe$/i.test(name)) return false
  for (const ch of name) {
    if (ch.charCodeAt(0) < 0x20 || '\\/:*?"<>|'.includes(ch)) return false
  }
  return true
}

/** Base of the live capture's session names; the helper adds its PID and a counter (see uniqueSessionName). Also the fixed name older versions used. */
export const LIVE_SESSION_NAME = 'Vizor'
/** Base of a "Test FPS capture" run's session names, so it never stops the live capture's trace session. */
export const TEST_SESSION_NAME = 'VizorTest'

/** A trace session name no earlier run can own: base, the helper's PID and a per-start counter. */
export function uniqueSessionName(base: string, helperPid: number, n: number): string {
  return `${base}_${helperPid}_${n}`
}

/**
 * Parses a trace session name this app created: the helper PID for the unique names (null for the
 * fixed names older versions used). Anything else (another program's session, a name that merely
 * starts alike) is null: it must never be stopped by this app.
 */
export function parseOwnSessionName(name: string): { name: string; helperPid: number | null } | null {
  const m = /^(?:Vizor|GameControlCenter)(?:Test)?(?:_(\d{1,10})_\d{1,10})?$/.exec(name)
  if (!m) return null
  return { name, helperPid: m[1] === undefined ? null : Number(m[1]) }
}

/**
 * Arguments for watching every presenting program. The capture is NOT limited with --process_name:
 * the helper keeps only the game's rows, but it has to see the others to say "frames arrive, just
 * not from your game" and to list which programs do present (a game started by a stub program
 * presents from a different executable than the one in the library). The CSV says which process
 * presented each frame, so a game that restarts under a new PID is still followed.
 *
 * No --stop_existing_session: the helper ends leftover sessions in a step of its own (logman stop)
 * and gives every start a session name that cannot exist yet, so a name clash is an explicit
 * PresentMon error and not a silently replaced trace.
 */
export function presentMonCaptureArgs(sessionName: string = LIVE_SESSION_NAME): string[] {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(sessionName)) throw new Error(`refusing to give PresentMon the session name "${sessionName}"`)
  return ['--output_stdout', '--no_console_stats', '--v2_metrics', '--session_name', sessionName]
}

/**
 * Arguments for watching one program only (PresentMon filters by image name itself). Kept for
 * callers that want the cheaper, filtered capture; the helper uses presentMonCaptureArgs.
 */
export function presentMonArgs(exeName: string): string[] {
  if (!isSafeExeName(exeName)) throw new Error(`refusing to give PresentMon the program name "${exeName}"`)
  return ['--process_name', exeName, ...presentMonCaptureArgs()]
}
