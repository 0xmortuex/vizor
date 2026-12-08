/**
 * dpcdoc: the stutter driver finder / crackle doctor service. One test at a time, shared by both entry points
 * (Doctor: "Find what causes stutter"; Audio: "Find the cause of audio crackle"): record for 30 or 60 seconds,
 * then stop, read and analyze. The last report stays in memory until the app closes (no file is written).
 *
 * The recorder is the admin helper (src/helper/dpcdoc.ts) or, in safe mode, a fake that returns sample data
 * without touching the PC.
 */
import { analyzeDpc, dpcRawSchema, type DpcDocSnapshot, type DpcFocus, type DpcRaw, type DpcSeconds } from '../../shared/dpcdoc'
import { FIXTURE_RAW } from './fixture'

export interface DpcRecorder {
  start(seconds: DpcSeconds): Promise<void>
  stop(): Promise<DpcRaw>
  cancel(): Promise<void>
}

export interface DpcDocDeps {
  recorder: DpcRecorder
  safeMode: boolean
  log: (line: string) => void
  /** Something changed (the pages poll; this nudges them). */
  changed: () => void
  /** Plain-words text of an error (translated by the caller). */
  words: {
    busy: string
    startFailed: (error: string) => string
    readFailed: (error: string) => string
  }
  now?: () => number
  setTimer?: (ms: number, fn: () => void) => () => void
}

/** The real recorder: three commands to the admin helper. */
export function helperRecorder(request: {
  start: (seconds: DpcSeconds) => Promise<unknown>
  stop: () => Promise<unknown>
  cancel: () => Promise<unknown>
}): DpcRecorder {
  return {
    start: async (seconds) => void (await request.start(seconds)),
    stop: async () => {
      const parsed = dpcRawSchema.safeParse(await request.stop())
      if (!parsed.success) throw new Error(`the helper sent a trace summary this version can not read (${parsed.error.issues[0]?.message ?? 'invalid'})`)
      return parsed.data
    },
    cancel: async () => void (await request.cancel())
  }
}

/** Safe mode: nothing is recorded; after the countdown the sample data comes back. */
export class FakeDpcRecorder implements DpcRecorder {
  readonly calls: string[] = []
  failStart: string | null = null
  failStop: string | null = null
  constructor(private readonly raw: DpcRaw = FIXTURE_RAW) {}
  async start(seconds: DpcSeconds): Promise<void> {
    this.calls.push(`start ${seconds}`)
    if (this.failStart) throw new Error(this.failStart)
  }
  async stop(): Promise<DpcRaw> {
    this.calls.push('stop')
    if (this.failStop) throw new Error(this.failStop)
    return { ...this.raw }
  }
  async cancel(): Promise<void> {
    this.calls.push('cancel')
  }
}

export class DpcDocService {
  private snap: DpcDocSnapshot
  private stopTimer: (() => void) | null = null
  private finishing: Promise<void> | null = null
  private readonly now: () => number
  private readonly setTimer: (ms: number, fn: () => void) => () => void

  constructor(private readonly deps: DpcDocDeps) {
    this.now = deps.now ?? Date.now
    this.setTimer =
      deps.setTimer ??
      ((ms, fn) => {
        const t = setTimeout(fn, ms)
        return () => clearTimeout(t)
      })
    this.snap = { phase: 'idle', focus: null, seconds: null, startedAt: null, endsAt: null, report: null, finishedAt: null, error: null, safeMode: deps.safeMode }
  }

  snapshot(): DpcDocSnapshot {
    return { ...this.snap }
  }

  private set(patch: Partial<DpcDocSnapshot>): void {
    this.snap = { ...this.snap, ...patch }
    this.deps.changed()
  }

  get busy(): boolean {
    return this.snap.phase === 'starting' || this.snap.phase === 'recording' || this.snap.phase === 'analyzing'
  }

  /** Start a test. A failure to start is kept in the snapshot (shown on the card) and raised. */
  async start(focus: DpcFocus, seconds: DpcSeconds): Promise<DpcDocSnapshot> {
    if (this.busy) throw new Error(this.deps.words.busy)
    this.set({ phase: 'starting', focus, seconds, startedAt: null, endsAt: null, error: null })
    this.deps.log(`dpcdoc: starting a ${seconds} s test (${focus})${this.deps.safeMode ? ' [safe mode: sample data]' : ''}`)
    try {
      await this.deps.recorder.start(seconds)
    } catch (err) {
      const msg = this.deps.words.startFailed((err as Error).message)
      this.deps.log(`dpcdoc: start failed: ${(err as Error).message}`)
      this.set({ phase: 'error', error: msg })
      throw new Error(msg, { cause: err })
    }
    const startedAt = this.now()
    this.set({ phase: 'recording', startedAt, endsAt: startedAt + seconds * 1000 })
    this.stopTimer = this.setTimer(seconds * 1000, () => {
      this.stopTimer = null
      this.finishing = this.finish()
    })
    return this.snapshot()
  }

  private async finish(): Promise<void> {
    this.set({ phase: 'analyzing' })
    try {
      const raw = await this.deps.recorder.stop()
      const report = analyzeDpc(raw)
      this.deps.log(
        `dpcdoc: done: ${raw.dpcIsrEvents} DPC/ISR events in ${raw.seconds.toFixed(1)} s, ${report.modules.length} drivers; worst ${report.worst ? `${report.worst.file} ${Math.round(report.worst.maxUs)} us` : 'none'}; stutter risk ${report.stutter.length}, crackle risk ${report.crackle.length}`
      )
      this.set({ phase: 'done', report, finishedAt: this.now(), startedAt: null, endsAt: null, error: null })
    } catch (err) {
      this.deps.log(`dpcdoc: stopping or reading the trace failed: ${(err as Error).message}`)
      this.set({ phase: 'error', startedAt: null, endsAt: null, error: this.deps.words.readFailed((err as Error).message) })
    }
  }

  /** Wait for a stop that is in progress (tests). */
  async settled(): Promise<void> {
    await this.finishing
  }

  /** Cancel a recording (nothing is analyzed). While the trace is being read, cancel is not possible. */
  async cancel(): Promise<DpcDocSnapshot> {
    if (this.snap.phase !== 'recording') return this.snapshot()
    this.stopTimer?.()
    this.stopTimer = null
    try {
      await this.deps.recorder.cancel()
    } catch (err) {
      this.deps.log(`dpcdoc: cancel failed: ${(err as Error).message}`)
      this.set({ phase: 'error', startedAt: null, endsAt: null, error: (err as Error).message })
      throw err
    }
    this.deps.log('dpcdoc: test cancelled')
    this.set({ phase: this.snap.report ? 'done' : 'idle', startedAt: null, endsAt: null })
    return this.snapshot()
  }

  /** Forget the last report and error. */
  clear(): DpcDocSnapshot {
    if (this.busy) throw new Error(this.deps.words.busy)
    this.set({ phase: 'idle', focus: null, seconds: null, report: null, finishedAt: null, error: null })
    return this.snapshot()
  }

  /** On quit: a recording is cancelled. Returns the problems (empty when all went well). */
  async shutdown(): Promise<string[]> {
    if (this.snap.phase !== 'recording') return []
    try {
      await this.cancel()
      return []
    } catch (err) {
      return [(err as Error).message]
    }
  }
}
