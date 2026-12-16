/**
 * Mouse and controller check (Doctor › Mouse & controller). The renderer records the time stamps of the
 * mouse's reports (`pointerrawupdate` + `getCoalescedEvents()`) while the person moves it for 5 seconds;
 * `mouseRate` turns them into the report rate and how steady it is. The last result is kept in
 * mouse-check.json (src/main/mousecheck/service.ts) and shown as a Doctor check.
 * The controller test reads one XInput controller through three short steps (hands off, circle both sticks,
 * squeeze both triggers); `padTest` turns the readings into drift, edge reach and trigger travel.
 */
import { z } from 'zod'
import type { PadRaw } from './qp-pad'

export const MOUSECHECK_FILE = 'mouse-check.json'
export const MOUSECHECK_FILE_VERSION = 2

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

/** How long each controller test step reads, in ms. */
export const PAD_STEP_MS = 3000
/** Resting drift above this (percent of full travel) warns. */
export const PAD_DRIFT_WARN_PCT = 5
/** A stick reaching this far (percent) up, down, left and right reaches its edges. */
export const PAD_EDGE_PCT = 90
/** A trigger squeezed to this (percent) counts as reaching 100% (the last few steps are often lost). */
export const PAD_TRIGGER_FULL_PCT = 98

const pct = z.number().int().min(0).max(100)
const stickSchema = z.object({ driftPct: pct, reachPct: pct }).strict()
export const padResultSchema = z.object({ left: stickSchema, right: stickSchema, lt: pct, rt: pct }).strict()
export type PadStick = z.infer<typeof stickSchema>
export type PadResult = z.infer<typeof padResultSchema>

export const mouseCheckFileSchema = z
  .object({
    version: z.literal(MOUSECHECK_FILE_VERSION),
    last: mouseRateSchema.extend({ at: z.iso.datetime() }).strict().nullable(),
    /** The last controller test. */
    pad: padResultSchema.extend({ at: z.iso.datetime() }).strict().nullable()
  })
  .strict()
export type MouseCheckFile = z.infer<typeof mouseCheckFileSchema>
export type MouseResult = NonNullable<MouseCheckFile['last']>
export type PadTestResult = NonNullable<MouseCheckFile['pad']>

export const MOUSECHECK_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  // 1 -> 2: the controller test, not run yet.
  1: (raw) => ({ ...(raw as object), version: 2, pad: null })
}

export function createDefaultMouseCheckFile(): MouseCheckFile {
  return { version: MOUSECHECK_FILE_VERSION, last: null, pad: null }
}

export interface MouseCheckState {
  last: MouseResult | null
  pad: PadTestResult | null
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

/** A stick axis (int16) as a percentage of full travel, 0-100. */
function axisPct(v: number): number {
  return Math.min(100, Math.round((Math.abs(v) / 32767) * 100))
}

function stick(rest: readonly PadRaw[], circles: readonly PadRaw[], x: 'lx' | 'rx', y: 'ly' | 'ry'): PadStick {
  const driftPct = Math.max(...rest.map((p) => Math.min(100, Math.round((Math.hypot(p[x], p[y]) / 32767) * 100))))
  const far = (pick: (p: PadRaw) => number): number => Math.max(...circles.map((p) => axisPct(Math.max(0, pick(p)))))
  const reachPct = Math.min(far((p) => p[x]), far((p) => -p[x]), far((p) => p[y]), far((p) => -p[y]))
  return { driftPct, reachPct }
}

/**
 * The controller test from its three steps' readings: each stick's furthest resting distance from the
 * centre (drift), how far it gets in its weakest direction of up, down, left and right (reach), and each
 * trigger's furthest travel. Raises when a step has no reading.
 */
export function padTest(rest: readonly PadRaw[], circles: readonly PadRaw[], squeeze: readonly PadRaw[]): PadResult {
  if (rest.length === 0 || circles.length === 0 || squeeze.length === 0) throw new Error('a controller test step has no reading')
  const trigger = (v: number): number => Math.min(100, Math.round((v / 255) * 100))
  return {
    left: stick(rest, circles, 'lx', 'ly'),
    right: stick(rest, circles, 'rx', 'ry'),
    lt: Math.max(...squeeze.map((p) => trigger(p.lt))),
    rt: Math.max(...squeeze.map((p) => trigger(p.rt)))
  }
}

/** The deadzone to set in a game for this drift: the next 5% step above it (drift 7% -> 10%). */
export function suggestedDeadzone(driftPct: number): number {
  return Math.min(100, Math.ceil((driftPct + 1) / 5) * 5)
}

export const stickDrifts = (s: PadStick): boolean => s.driftPct > PAD_DRIFT_WARN_PCT
export const stickReachesEdges = (s: PadStick): boolean => s.reachPct >= PAD_EDGE_PCT
export const triggerFull = (pctValue: number): boolean => pctValue >= PAD_TRIGGER_FULL_PCT
