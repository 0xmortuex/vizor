/**
 * clips: watches Discord's Clips recorder while games run (the rule is in shared/clips.ts). It is fed the
 * process list the controller already polls (every 2 s) and reads the recorder's CPU time only every
 * CLIPS_SAMPLE_MS, and only while a game runs: no timer and no process list of its own.
 *
 * Each game's run is handed to its session record when the session ends (SessionsService.clipsFor);
 * `onOver` fires once per run when the recorder first crosses the rule (the app decides whether to notify).
 * Safe mode reads nothing; VIZOR_CLIPS_FIXTURE=<percent> feeds a made-up recorder (fixtureClips).
 */
import { t } from '../i18n'
import { CLIPS_EXE, CLIPS_SAMPLE_MS, ClipsTally, type ClipsNote } from '../../shared/clips'
import type { ProcessInfo } from '../../shared/types'

/** A run whose game vanished but whose session never took it is dropped after this long. */
const ORPHAN_MS = 60_000

export interface ClipsWatcherDeps {
  now: () => number
  running: () => { gameId: string; name: string }[]
  /** The recorder's PIDs in this process list. */
  find: (processes: readonly ProcessInfo[]) => number[]
  /** CPU time used so far (ms) by each of these PIDs; a PID that could not be read is left out. */
  cpuTimes: (pids: readonly number[]) => Map<number, number>
  /** The recorder crossed the rule during this game's run (once per run). */
  onOver: (game: { gameId: string; name: string }, note: ClipsNote) => void
  /** A read that failed (said once until a read works again). */
  report: (message: string) => void
}

export class ClipsWatcher {
  private readonly runs = new Map<string, { tally: ClipsTally; seenAt: number; over: boolean }>()
  private lastAt: number | null = null
  private failed = false

  constructor(private readonly d: ClipsWatcherDeps) {}

  /** One process list (ProcessWatcher's onSnapshot). */
  onSnapshot(processes: readonly ProcessInfo[]): void {
    const now = this.d.now()
    const games = this.d.running()
    for (const [id, run] of this.runs) if (now - run.seenAt > ORPHAN_MS) this.runs.delete(id)
    if (games.length === 0 || (this.lastAt !== null && now - this.lastAt < CLIPS_SAMPLE_MS)) return
    this.lastAt = now
    const pids = this.d.find(processes)
    const cpu = pids.length > 0 ? this.d.cpuTimes(pids) : new Map<number, number>()
    const unread = pids.filter((pid) => !cpu.has(pid))
    if (unread.length > 0) {
      if (!this.failed) this.d.report(t('sessions.clips.err.read', { pids: unread.join(', ') }))
      this.failed = true
    } else this.failed = false
    for (const g of games) {
      let run = this.runs.get(g.gameId)
      if (!run) {
        run = { tally: new ClipsTally(), seenAt: now, over: false }
        this.runs.set(g.gameId, run)
      }
      run.seenAt = now
      run.tally.push(now, cpu)
      const note = run.over ? null : run.tally.judge()
      if (note) {
        run.over = true
        this.d.onOver(g, note)
      }
    }
  }

  /** The note of a game's run (null when the recorder did not cross the rule). The run is forgotten. */
  noteFor(gameId: string): ClipsNote | null {
    const run = this.runs.get(gameId)
    this.runs.delete(gameId)
    return run ? run.tally.judge() : null
  }
}

/** The recorder's PIDs in a process list. */
export function findClips(processes: readonly ProcessInfo[]): number[] {
  return processes.filter((p) => p.name.toLowerCase() === CLIPS_EXE).map((p) => p.pid)
}

/** The real CPU times (GetProcessTimes through `read`). */
export function cpuTimesOf(read: (pid: number) => number | null): (pids: readonly number[]) => Map<number, number> {
  return (pids) => {
    const out = new Map<number, number>()
    for (const pid of pids) {
      const ms = read(pid)
      if (ms !== null) out.set(pid, ms)
    }
    return out
  }
}

/** Safe-mode demo only (VIZOR_CLIPS_FIXTURE=<percent>): one made-up recorder (PID 1) busy at that percent of a core. */
export function fixtureClips(pct: number, now: () => number): Pick<ClipsWatcherDeps, 'find' | 'cpuTimes'> {
  if (!Number.isFinite(pct) || pct < 0 || pct > 25600) throw new Error(`VIZOR_CLIPS_FIXTURE must be a percent from 0 to 25600, not "${String(pct)}"`)
  const start = now()
  return { find: () => [1], cpuTimes: () => new Map([[1, ((now() - start) * pct) / 100]]) }
}
