/**
 * bound: CPU-limited, GPU-limited, balanced or held by a frame cap, from PresentMon's own per-frame
 * timings. Pure: no clock, no files, no Electron. Time is passed in.
 *
 * What is read (PresentMon 2.x, `--v2_metrics`, the CSV Vizor already asks for):
 *  - FrameTime: time between this frame and the previous one;
 *  - GPUBusy: how long the GPU was actually working on the frame (1.x spells it msGPUActive);
 *  - CPUBusy: how long the game's CPU work for the frame took (optional; extra evidence for a cap).
 *
 * The rule, over the last BOUND_WINDOW_MS of frame time:
 *  - GPU share = sum(GPUBusy) / sum(FrameTime). When the GPU is busy almost the whole frame
 *    (>= GPU_ENTER), the GPU sets the pace: GPU-limited.
 *  - When the GPU idles a good part of each frame (< GPU_IDLE), something else sets the pace. That is
 *    a frame cap / V-Sync when the frame times are flat at a common cap rate or extremely flat
 *    (CV <= CAP_FLAT_CV), or when the CPU also waits a large share of each frame (CPUBusy <=
 *    1 - CAP_CPU_WAIT); otherwise it is the CPU: CPU-limited.
 *  - In between: balanced (neither part clearly holds the game back).
 * Hysteresis: a state is left only when its own threshold is crossed by a margin (GPU_EXIT, CPU_EXIT),
 * and a new state must hold for BOUND_DWELL_MS before it is shown, so the badge does not flicker.
 * A frame without a GPU busy value is never counted as zero: with too few such values there is no answer.
 */
import { COMMON_CAPS } from './bottleneck'
import { median } from './lag-engine'

export const BOUND_STATES = ['cpu', 'gpu', 'balanced', 'cap'] as const
export type BoundState = (typeof BOUND_STATES)[number]

/** The window the state is read over (ms of frame time). */
export const BOUND_WINDOW_MS = 2000
/** A new state must hold this long (by the clock passed in) before it is shown. */
export const BOUND_DWELL_MS = 1500
/** GPU busy share at or above which the GPU sets the pace. */
export const GPU_ENTER = 0.9
/** ... and below which a GPU-limited state is left. */
export const GPU_EXIT = 0.85
/** GPU busy share below which the GPU clearly idles (CPU-limited or capped). */
export const GPU_IDLE = 0.75
/** A CPU-limited (or capped) state is left only when the GPU share climbs above this. */
export const CPU_EXIT = 0.8
/** Frame-time coefficient of variation at or below which frames count as flat (near a common cap). */
export const CAP_STEADY_CV = 0.06
/** ... and at or below which they count as flat at any rate (an in-game limiter at an odd number). */
export const CAP_FLAT_CV = 0.03
/** A common cap matches when the FPS is within this fraction of it. */
export const CAP_TOLERANCE = 0.02
/** The CPU waits (FrameTime - CPUBusy) at least this share of each frame while capped. */
export const CAP_CPU_WAIT = 0.3
/** At least this many frames and this much frame time in the window. */
export const MIN_WINDOW_FRAMES = 10
export const MIN_WINDOW_MS = 500
/** At least this share of the window's frames must have a GPU busy value. */
export const MIN_GPU_COVERAGE = 0.5

/** One frame as PresentMon reported it. null = the cell was NA. */
export interface BoundFrame {
  ms: number
  gpuBusyMs: number | null
  cpuBusyMs?: number | null
}

/** The readings of one window. */
export interface BoundWindow {
  frames: number
  /** Sum of frame times of the frames that had a GPU busy value, ms. */
  ms: number
  /** sum(GPUBusy) / sum(FrameTime), 0..1 (GPUBusy above the frame time is capped at it). */
  gpuShare: number
  /** sum(CPUBusy) / sum(FrameTime) over frames with a CPU busy value, or null when too few had one. */
  cpuShare: number | null
  fps: number
  /** Coefficient of variation of the frame times. */
  cv: number
}

/** The readings of a window, or null when there is not enough to say anything (never a guess). */
export function boundWindow(frames: readonly BoundFrame[]): BoundWindow | null {
  if (frames.length < MIN_WINDOW_FRAMES) return null
  let ms = 0
  let gpu = 0
  let withGpu = 0
  let cpuMs = 0
  let cpu = 0
  let withCpu = 0
  let all = 0
  let sq = 0
  for (const f of frames) {
    if (!(f.ms > 0)) continue
    all += f.ms
    sq += f.ms * f.ms
    if (f.gpuBusyMs !== null && f.gpuBusyMs >= 0) {
      withGpu++
      ms += f.ms
      gpu += Math.min(f.gpuBusyMs, f.ms)
    }
    if (f.cpuBusyMs !== undefined && f.cpuBusyMs !== null && f.cpuBusyMs >= 0) {
      withCpu++
      cpuMs += f.ms
      cpu += Math.min(f.cpuBusyMs, f.ms)
    }
  }
  if (withGpu < frames.length * MIN_GPU_COVERAGE || withGpu < MIN_WINDOW_FRAMES || ms < MIN_WINDOW_MS) return null
  const n = frames.length
  const mean = all / n
  const variance = Math.max(0, sq / n - mean * mean)
  return {
    frames: n,
    ms,
    gpuShare: gpu / ms,
    cpuShare: withCpu >= frames.length * MIN_GPU_COVERAGE && cpuMs > 0 ? cpu / cpuMs : null,
    fps: 1000 / mean,
    cv: mean > 0 ? Math.sqrt(variance) / mean : 0
  }
}

/** The common cap the FPS sits at, or null. */
export function commonCapNear(fps: number): number | null {
  for (const c of COMMON_CAPS) if (Math.abs(fps - c) <= c * CAP_TOLERANCE) return c
  return null
}

/** Whether something other than the CPU or GPU holds the frame rate (a limiter or V-Sync). */
export function looksCapped(w: BoundWindow): boolean {
  if (w.cpuShare !== null && w.cpuShare <= 1 - CAP_CPU_WAIT) return true
  if (w.cv <= CAP_FLAT_CV) return true
  return w.cv <= CAP_STEADY_CV && commonCapNear(w.fps) !== null
}

/**
 * The state of one window. `current` is the state shown now: its own exit threshold applies
 * (hysteresis), so a reading close to a boundary keeps the current state.
 */
export function classifyBound(w: BoundWindow, current: BoundState | null = null): BoundState {
  const gpuLimit = current === 'gpu' ? GPU_EXIT : GPU_ENTER
  if (w.gpuShare >= gpuLimit) return 'gpu'
  const idleLimit = current === 'cpu' || current === 'cap' ? CPU_EXIT : GPU_IDLE
  if (w.gpuShare < idleLimit) return looksCapped(w) ? 'cap' : 'cpu'
  return 'balanced'
}

/** The newest frames covering `windowMs` of frame time (the one crossing the edge included). */
export function lastWindow<T extends { ms: number }>(frames: readonly T[], windowMs: number = BOUND_WINDOW_MS): T[] {
  let sum = 0
  let i = frames.length - 1
  for (; i >= 0; i--) {
    sum += (frames[i] as T).ms
    if (sum >= windowMs) break
  }
  return frames.slice(Math.max(0, i))
}

/** What the badge shows now. */
export interface BoundView {
  state: BoundState
  gpuShare: number
  cpuShare: number | null
  fps: number
  frames: number
}

/**
 * The smoothed state: a candidate state must hold BOUND_DWELL_MS (by `now`) before it replaces the
 * shown one. Feed it one window reading at a time.
 */
export class BoundSmoother {
  private shown: BoundState | null = null
  private candidate: { state: BoundState; since: number } | null = null
  private last: BoundWindow | null = null

  /** Read a window at `now`; null `w` (not enough data) clears the state. Returns what to show. */
  update(w: BoundWindow | null, now: number): BoundView | null {
    if (w === null) {
      this.reset()
      return null
    }
    this.last = w
    const raw = classifyBound(w, this.shown)
    if (this.shown === null) {
      // The first reading is shown at once: there is nothing to flicker from.
      this.shown = raw
      this.candidate = null
    } else if (raw === this.shown) {
      this.candidate = null
    } else if (this.candidate === null || this.candidate.state !== raw) {
      this.candidate = { state: raw, since: now }
    } else if (now - this.candidate.since >= BOUND_DWELL_MS) {
      this.shown = raw
      this.candidate = null
    }
    return this.view()
  }

  view(): BoundView | null {
    if (this.shown === null || this.last === null) return null
    return { state: this.shown, gpuShare: this.last.gpuShare, cpuShare: this.last.cpuShare, fps: this.last.fps, frames: this.last.frames }
  }

  reset(): void {
    this.shown = null
    this.candidate = null
    this.last = null
  }
}

/** What the overlay receives. 'unsupported': PresentMon gave no GPU busy column (nothing is shown). */
export type BoundLive = { status: 'ok'; view: BoundView } | { status: 'collecting' } | { status: 'unsupported' }

/** Whether the badge is on: the person's choice, else on in Advanced and Debug, off in Basic. */
export function boundBadgeOn(choice: boolean | undefined, advanced: boolean): boolean {
  return choice ?? advanced
}

// ---- stutter ----------------------------------------------------------------------------------------

/**
 * The stutter score of a session, 0 to 100, higher is smoother:
 *  - a stutter is a frame that took more than STUTTER_FACTOR times the running median frame time (the
 *    median of the previous STUTTER_MEDIAN_FRAMES frames) and at least STUTTER_MIN_EXTRA_MS more than
 *    it (so a 3 ms frame at 600 FPS is not a stutter);
 *  - stutters per minute of play cost 3 points each, up to STUTTER_RATE_MAX_PENALTY;
 *  - the 1% low as a share of the average FPS costs up to LOW_MAX_PENALTY: none at LOW_RATIO_GOOD or
 *    above, the full penalty at LOW_RATIO_BAD or below, in a straight line between.
 * Score = 100 - rate penalty - lows penalty, rounded.
 */
export const STUTTER_FACTOR = 2
export const STUTTER_MIN_EXTRA_MS = 4
export const STUTTER_MEDIAN_FRAMES = 120
/** The running median is recomputed every this many frames. */
export const STUTTER_MEDIAN_EVERY = 8
/** No stutter is counted before this many frames (the median needs a history). */
export const STUTTER_WARMUP_FRAMES = 30
export const STUTTER_POINTS_PER_RATE = 3
export const STUTTER_RATE_MAX_PENALTY = 60
export const LOW_RATIO_GOOD = 0.9
export const LOW_RATIO_BAD = 0.3
export const LOW_MAX_PENALTY = 40
/** A score needs at least this much frame time and this many frames. */
export const STUTTER_MIN_MS = 60_000
export const STUTTER_MIN_FRAMES = 1000
/** Sessions of the same game the score is compared with. */
export const STUTTER_COMPARE_LAST = 10

/** Counts stutters in a stream of frame times. Memory is fixed. */
export class StutterCounter {
  frames = 0
  totalMs = 0
  stutters = 0
  private readonly ring: number[] = []
  private next = 0
  private median: number | null = null
  private sinceMedian = 0

  add(ms: number): void {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 60_000) return
    if (this.median !== null && this.frames >= STUTTER_WARMUP_FRAMES && ms > STUTTER_FACTOR * this.median && ms - this.median >= STUTTER_MIN_EXTRA_MS) this.stutters++
    this.frames++
    this.totalMs += ms
    if (this.ring.length < STUTTER_MEDIAN_FRAMES) this.ring.push(ms)
    else {
      this.ring[this.next] = ms
      this.next = (this.next + 1) % STUTTER_MEDIAN_FRAMES
    }
    this.sinceMedian++
    if (this.median === null || this.sinceMedian >= STUTTER_MEDIAN_EVERY) {
      this.median = median(this.ring) // the lag detective's median
      this.sinceMedian = 0
    }
  }
}

export interface StutterInputs {
  frames: number
  totalMs: number
  stutters: number
  avgFps: number | null
  low1Fps: number | null
}

export interface StutterScore {
  score: number
  perMin: number
  /** 1% low / average FPS, 0..1. */
  lowRatio: number
}

export type StutterMissing = 'too-short' | 'no-lows'

/** The score, or why there is none. */
export function stutterScore(i: StutterInputs): { score: StutterScore } | { missing: StutterMissing } {
  if (i.frames < STUTTER_MIN_FRAMES || i.totalMs < STUTTER_MIN_MS) return { missing: 'too-short' }
  if (i.avgFps === null || i.low1Fps === null || i.avgFps <= 0) return { missing: 'no-lows' }
  const perMin = i.stutters / (i.totalMs / 60_000)
  const lowRatio = Math.max(0, Math.min(1, i.low1Fps / i.avgFps))
  const ratePenalty = Math.min(STUTTER_RATE_MAX_PENALTY, perMin * STUTTER_POINTS_PER_RATE)
  const lowPenalty = LOW_MAX_PENALTY * Math.max(0, Math.min(1, (LOW_RATIO_GOOD - lowRatio) / (LOW_RATIO_GOOD - LOW_RATIO_BAD)))
  return { score: { score: Math.max(0, Math.min(100, Math.round(100 - ratePenalty - lowPenalty))), perMin, lowRatio } }
}

/** "Smoother than N of your last M sessions": M is at most STUTTER_COMPARE_LAST; ties do not count as smoother. */
export function compareStutter(score: number, previous: readonly number[]): { smootherThan: number; of: number } {
  const last = previous.slice(-STUTTER_COMPARE_LAST)
  return { smootherThan: last.filter((p) => score > p).length, of: last.length }
}

// ---- safe mode --------------------------------------------------------------------------------------

/**
 * Made-up frames for safe mode (VIZOR_BOUND_FIXTURE=1): one second of frames at `tick`, cycling
 * GPU-limited, CPU-limited and capped every 20 seconds. Deterministic.
 */
export function syntheticBoundFrames(tick: number): BoundFrame[] {
  const phase = Math.floor(tick / 20) % 3
  const out: BoundFrame[] = []
  let sum = 0
  let i = 0
  while (sum < 1000) {
    const wobble = Math.sin((tick * 61 + i) * 0.7)
    let f: BoundFrame
    if (phase === 0) {
      const ms = 9 + wobble * 0.8
      f = { ms, gpuBusyMs: ms * 0.97, cpuBusyMs: ms * 0.55 }
    } else if (phase === 1) {
      const ms = 7 + wobble * 1.5
      f = { ms, gpuBusyMs: ms * 0.5, cpuBusyMs: ms * 0.95 }
    } else {
      const ms = 1000 / 144 + wobble * 0.05
      f = { ms, gpuBusyMs: ms * 0.45, cpuBusyMs: ms * 0.4 }
    }
    out.push(f)
    sum += f.ms
    i++
  }
  return out
}
