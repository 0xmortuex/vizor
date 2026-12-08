/**
 * bound: the game recap's "What limited your FPS" and stutter score. A session's frames are fed in
 * order (BoundRun); every second of frame time gets the smoothed state of src/shared/bound.ts (or "no
 * reading"), and the stutter counter sees every frame. When the game ends, buildBoundRecap turns that
 * into the numbers recap.json keeps: seconds per state, a strip of at most BOUND_STRIP_MAX buckets, the
 * stutter score and how it compares with this game's previous recaps. Pure: no files, no clock.
 */
import { z } from 'zod'
import {
  BOUND_WINDOW_MS,
  BoundSmoother,
  boundWindow,
  compareStutter,
  lastWindow,
  STUTTER_COMPARE_LAST,
  StutterCounter,
  stutterScore,
  type BoundFrame,
  type BoundState
} from './bound'

/** Most buckets in the stored strip. */
export const BOUND_STRIP_MAX = 120
/** A verdict needs at least this many seconds with a reading. */
export const BOUND_MIN_SECONDS = 60
/** A state is "mostly" when it covers at least this share of the seconds with a reading. */
export const BOUND_MOSTLY = 0.6

/** One letter per state in the strip; '-' is a second without a reading. */
export const STATE_CODE = { cpu: 'c', gpu: 'g', balanced: 'b', cap: 'f' } as const satisfies Record<BoundState, string>
type Code = (typeof STATE_CODE)[BoundState] | '-'
const CODE_STATE: Record<string, BoundState> = { c: 'cpu', g: 'gpu', b: 'balanced', f: 'cap' }

/** What a finished run hands to the recap. */
export interface BoundRunData {
  frames: number
  /** Frames that had a GPU busy value. */
  gpuFrames: number
  /** The states per second of frame time, as runs: [code, seconds]. */
  runs: Array<[Code, number]>
  stutter: { frames: number; totalMs: number; stutters: number }
}

/** One game run's frames (one swap chain), in order. Memory: the 2 s window and the runs. */
export class BoundRun {
  private readonly window: BoundFrame[] = []
  private readonly smoother = new BoundSmoother()
  private readonly stutter = new StutterCounter()
  private readonly runs: Array<[Code, number]> = []
  private clock = 0
  private nextSecond = 1000
  frames = 0
  gpuFrames = 0

  add(f: BoundFrame): void {
    if (!Number.isFinite(f.ms) || f.ms <= 0 || f.ms > 60_000) return
    this.frames++
    if (f.gpuBusyMs !== null) this.gpuFrames++
    this.stutter.add(f.ms)
    this.window.push(f)
    this.clock += f.ms
    const keep = lastWindow(this.window, BOUND_WINDOW_MS)
    if (keep.length < this.window.length) this.window.splice(0, this.window.length - keep.length)
    if (this.clock >= this.nextSecond) {
      const view = this.smoother.update(boundWindow(this.window), this.clock)
      const code: Code = view === null ? '-' : STATE_CODE[view.state]
      // A long frame (a freeze) covers several seconds; they all get the state read after it.
      const seconds = Math.floor((this.clock - this.nextSecond) / 1000) + 1
      this.nextSecond += seconds * 1000
      const last = this.runs[this.runs.length - 1]
      if (last && last[0] === code) last[1] += seconds
      else this.runs.push([code, seconds])
    }
  }

  data(): BoundRunData {
    return { frames: this.frames, gpuFrames: this.gpuFrames, runs: this.runs.map(([c, n]) => [c, n]), stutter: { frames: this.stutter.frames, totalMs: this.stutter.totalMs, stutters: this.stutter.stutters } }
  }
}

// ---- what recap.json keeps --------------------------------------------------------------------------

const secs = z.number().int().min(0).max(10_000_000)
const score = z.number().int().min(0).max(100)

export const recapBoundSchema = z
  .object({
    v: z.literal(1),
    /** 'no': frames came, but PresentMon reported no GPU busy time (nothing was classified). */
    gpuBusy: z.enum(['yes', 'no', 'no-frames']),
    seconds: z.object({ cpu: secs, gpu: secs, balanced: secs, cap: secs, none: secs }).strict(),
    /** One letter per bucket: c CPU, g GPU, b balanced, f frame cap, - no reading. */
    strip: z.string().max(BOUND_STRIP_MAX).regex(/^[cgbf-]*$/),
    stutter: z
      .object({
        score,
        perMin: z.number().min(0).max(100_000),
        lowRatio: z.number().min(0).max(1),
        stutters: z.number().int().min(0),
        minutes: z.number().min(0).max(1_000_000)
      })
      .strict()
      .nullable(),
    stutterMissing: z.enum(['too-short', 'no-lows', 'no-frames']).nullable(),
    /** This session against the previous ones of the same game (their scores, oldest first). */
    compare: z
      .object({ smootherThan: z.number().int().min(0), of: z.number().int().min(0).max(STUTTER_COMPARE_LAST), scores: z.array(score).max(STUTTER_COMPARE_LAST) })
      .strict()
      .nullable()
  })
  .strict()
export type RecapBound = z.infer<typeof recapBoundSchema>

/** One letter per bucket, at most `max` buckets; each bucket is its most common state (a reading beats none on a tie). */
export function stripOf(runs: ReadonlyArray<readonly [string, number]>, max: number = BOUND_STRIP_MAX): string {
  const total = runs.reduce((a, [, n]) => a + n, 0)
  if (total === 0) return ''
  const buckets = Math.min(max, total)
  const per = total / buckets
  let out = ''
  let run = 0
  let usedInRun = 0
  for (let b = 0; b < buckets; b++) {
    const start = b * per
    const end = (b + 1) * per
    const counts = new Map<string, number>()
    let pos = start
    while (pos < end - 1e-9 && run < runs.length) {
      const [code, n] = runs[run] as readonly [string, number]
      const left = n - usedInRun
      const take = Math.min(left, end - pos)
      counts.set(code, (counts.get(code) ?? 0) + take)
      pos += take
      usedInRun += take
      if (usedInRun >= n - 1e-9) {
        run++
        usedInRun = 0
      }
    }
    let best = '-'
    let bestN = -1
    for (const [code, n] of counts) {
      if (n > bestN + 1e-9 || (Math.abs(n - bestN) <= 1e-9 && best === '-' && code !== '-')) {
        best = code
        bestN = n
      }
    }
    out += best
  }
  return out
}

/**
 * The recap part of a finished run. `fps` is the session's own frame summary (its 1% low and average
 * come from the full histogram); `previous` are this game's earlier recaps' bound parts, oldest first.
 */
export function buildBoundRecap(run: BoundRunData | null, fps: { avgFps: number | null; low1Fps: number | null } | null, previous: ReadonlyArray<RecapBound | undefined>): RecapBound {
  const seconds = { cpu: 0, gpu: 0, balanced: 0, cap: 0, none: 0 }
  if (run === null || run.frames === 0) {
    return { v: 1, gpuBusy: 'no-frames', seconds, strip: '', stutter: null, stutterMissing: 'no-frames', compare: null }
  }
  for (const [code, n] of run.runs) {
    const state = CODE_STATE[code]
    if (state) seconds[state] += n
    else seconds.none += n
  }
  const s = stutterScore({ ...run.stutter, avgFps: fps?.avgFps ?? null, low1Fps: fps?.low1Fps ?? null })
  const stutter =
    'score' in s ? { score: s.score.score, perMin: Math.round(s.score.perMin * 100) / 100, lowRatio: Math.round(s.score.lowRatio * 1000) / 1000, stutters: run.stutter.stutters, minutes: Math.round((run.stutter.totalMs / 60_000) * 10) / 10 } : null
  const scores = previous.flatMap((p) => (p?.stutter ? [p.stutter.score] : [])).slice(-STUTTER_COMPARE_LAST)
  return {
    v: 1,
    gpuBusy: run.gpuFrames === 0 ? 'no' : 'yes',
    seconds,
    strip: stripOf(run.runs),
    stutter,
    stutterMissing: 'missing' in s ? s.missing : null,
    compare: stutter === null ? null : { ...compareStutter(stutter.score, scores), scores }
  }
}

// ---- the verdict ------------------------------------------------------------------------------------

export const BOUND_VERDICTS = ['mostly-cpu', 'mostly-gpu', 'mostly-cap', 'mostly-balanced', 'mixed', 'too-short', 'no-gpu-busy', 'no-frames'] as const
export type BoundVerdict = (typeof BOUND_VERDICTS)[number]

/** Percent of the seconds with a reading, per state (whole numbers that add up to 100), or null with none. */
export function boundShares(b: RecapBound): Record<BoundState, number> | null {
  const states: BoundState[] = ['cpu', 'gpu', 'balanced', 'cap']
  const total = states.reduce((a, s) => a + b.seconds[s], 0)
  if (total === 0) return null
  // Largest remainder, so the four numbers always add up to 100.
  const raw = states.map((s) => (b.seconds[s] / total) * 100)
  const out = raw.map(Math.floor)
  let left = 100 - out.reduce((a, v) => a + v, 0)
  const order = raw.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, c) => c.r - a.r)
  for (const { i } of order) {
    if (left <= 0) break
    out[i] = (out[i] as number) + 1
    left--
  }
  return { cpu: out[0] as number, gpu: out[1] as number, balanced: out[2] as number, cap: out[3] as number }
}

export function boundVerdict(b: RecapBound): BoundVerdict {
  if (b.gpuBusy === 'no-frames') return 'no-frames'
  if (b.gpuBusy === 'no') return 'no-gpu-busy'
  const states: BoundState[] = ['cpu', 'gpu', 'cap', 'balanced']
  const total = states.reduce((a, s) => a + b.seconds[s], 0)
  if (total < BOUND_MIN_SECONDS) return 'too-short'
  for (const s of states) if (b.seconds[s] / total >= BOUND_MOSTLY) return `mostly-${s}` as BoundVerdict
  return 'mixed'
}
