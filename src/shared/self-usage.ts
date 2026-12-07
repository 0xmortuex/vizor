// light: Vizor's own memory and CPU use, from Electron's app.getAppMetrics() (the main process, the windows' renderers,
// the GPU and utility processes). Helper programs it starts (ping.exe, PowerShell, typeperf, engines) are not in it.
// Samples are taken only when someone asks (the Debug line in Settings), never on a timer of their own.

/** One process in one sample. */
export interface SelfProc {
  pid: number
  /** When the process started (ms since epoch), so a reused PID is not mixed up with the one before it. */
  created: number
  /** Total CPU seconds since the process started. */
  cpuSec: number
  /** Working set in kilobytes. */
  wsKB: number
}

export interface SelfSample {
  at: number
  procs: SelfProc[]
}

export interface SelfUsage {
  /** Working set of all of Vizor's Electron processes, in MB. */
  memoryMB: number
  /** CPU of all of them as a percent of the whole PC (all cores, as Task Manager counts), null until a second sample. */
  cpuPct: number | null
  /** How many seconds the CPU figure covers (up to a minute). */
  windowSec: number
  processes: number
}

/** How far back the CPU figure looks. */
export const SELF_WINDOW_MS = 60_000

/** The sample to measure from: the newest one at least a minute old, else the oldest kept. */
export function baselineSample(history: readonly SelfSample[], now: number): SelfSample | null {
  let best: SelfSample | null = null
  for (const s of history) {
    if (s.at >= now) continue
    if (now - s.at >= SELF_WINDOW_MS) best = s
    else if (best === null) best = s
  }
  return best
}

/** The samples worth keeping after `now`: the newest one at least a minute old and everything younger. */
export function pruneSamples(history: readonly SelfSample[], now: number): SelfSample[] {
  const base = baselineSample(history, now)
  return history.filter((s) => s.at >= (base?.at ?? 0))
}

export function computeSelfUsage(base: SelfSample | null, current: SelfSample, cores: number): SelfUsage {
  const memoryMB = Math.round(current.procs.reduce((sum, p) => sum + p.wsKB, 0) / 1024)
  if (base === null || current.at <= base.at) return { memoryMB, cpuPct: null, windowSec: 0, processes: current.procs.length }
  const before = new Map(base.procs.map((p) => [`${p.pid}:${p.created}`, p.cpuSec]))
  let cpuSec = 0
  // A process that started inside the window counts from its start (0 s), one that ended is no longer listed.
  for (const p of current.procs) cpuSec += Math.max(0, p.cpuSec - (before.get(`${p.pid}:${p.created}`) ?? 0))
  const wallSec = (current.at - base.at) / 1000
  const cpuPct = Math.round(((cpuSec / wallSec / Math.max(1, cores)) * 100) * 10) / 10
  return { memoryMB, cpuPct, windowSec: Math.round(wallSec), processes: current.procs.length }
}
