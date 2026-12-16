/**
 * Mouse and controller check (Doctor › Mouse & controller). The renderer records the time stamps of the
 * mouse's reports (`pointerrawupdate` + `getCoalescedEvents()`) while the person moves it for 5 seconds;
 * `mouseRate` turns them into the report rate and how steady it is. The last result is kept in
 * mouse-check.json (src/main/mousecheck/service.ts) and shown as a Doctor check.
 */
import { z } from 'zod'

export const MOUSECHECK_FILE = 'mouse-check.json'
export const MOUSECHECK_FILE_VERSION = 1

/** How long the test records, in ms. */
export const MOUSE_TEST_MS = 5000
/** Below this the Doctor check warns. */
export const MOUSE_WARN_HZ = 500
/** Fewer counted intervals than this: the mouse was hardly moved, no result. */
export const MOUSE_MIN_SAMPLES = 100
/** A gap longer than this many typical intervals is a pause in the movement, not a report interval. */
const PAUSE_FACTOR = 2.5
/** Chromium coarsens event time stamps to 0.1 ms; jitter up to this is the clock, not the mouse. */
const CLOCK_STEP_MS = 0.1

export const mouseRateSchema = z
  .object({
    hz: z.number().int().min(1).max(20000),
    /** Standard deviation of the report intervals, ms. */
    jitterMs: z.number().min(0).max(1000),
    /** Intervals counted. */
    samples: z.number().int().min(MOUSE_MIN_SAMPLES).max(10_000_000)
  })
  .strict()
export type MouseRate = z.infer<typeof mouseRateSchema>

export const mouseCheckFileSchema = z
  .object({
    version: z.literal(MOUSECHECK_FILE_VERSION),
    last: mouseRateSchema.extend({ at: z.iso.datetime() }).strict().nullable()
  })
  .strict()
export type MouseCheckFile = z.infer<typeof mouseCheckFileSchema>
export type MouseResult = NonNullable<MouseCheckFile['last']>

export function createDefaultMouseCheckFile(): MouseCheckFile {
  return { version: MOUSECHECK_FILE_VERSION, last: null }
}

export interface MouseCheckState {
  last: MouseResult | null
  /** mouse-check.json could not be read (a new result cannot be saved until it is fixed). */
  loadError: string | null
}

function median(sorted: number[]): number {
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
}

/**
 * Report rate and steadiness from report time stamps (ms, in order). Pauses in the movement are left out:
 * the stamps are cut into runs at every gap longer than 2.5 typical intervals, and the rate is the reports
 * per second inside the runs (so stamps rounded by the clock still average out). Null when too few
 * intervals were counted (the mouse was hardly moved).
 */
export function mouseRate(stamps: readonly number[]): MouseRate | null {
  const gaps: number[] = []
  for (let i = 1; i < stamps.length; i++) gaps.push((stamps[i] as number) - (stamps[i - 1] as number))
  const positive = gaps.filter((g) => g > 0).sort((a, b) => a - b)
  if (positive.length === 0) return null
  const limit = median(positive) * PAUSE_FACTOR
  const kept = gaps.filter((g) => g >= 0 && g <= limit)
  if (kept.length < MOUSE_MIN_SAMPLES) return null
  const total = kept.reduce((a, b) => a + b, 0)
  if (total <= 0) return null
  const mean = total / kept.length
  const variance = kept.reduce((a, g) => a + (g - mean) ** 2, 0) / kept.length
  return { hz: Math.round(1000 / mean), jitterMs: Math.round(Math.sqrt(variance) * 1000) / 1000, samples: kept.length }
}

/** Steady: the intervals vary by at most a quarter of one interval (or by no more than the clock's step). */
export function isSteady(r: Pick<MouseRate, 'hz' | 'jitterMs'>): boolean {
  return r.jitterMs <= Math.max(0.25 * (1000 / r.hz), CLOCK_STEP_MS)
}
