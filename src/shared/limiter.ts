/**
 * limiter: the loudness spike limiter and the max volume cap (Audio page, App volumes tab; off by default).
 *
 * What it is: a volume FOLLOWER, not a sample-level limiter. Vizor reads each app's peak level about every
 * 50 ms (Windows' own session peak meter) and, when an app gets louder than the threshold, turns that app's
 * own volume down (the same per-app volume the Windows mixer shows), then brings it back slowly. The first
 * 50 to 100 ms of a spike still pass: only an audio driver could catch those, and Vizor installs none.
 *
 * Rules it keeps:
 *  - It only ever turns an app DOWN from the person's own level ("base"), never above it.
 *  - A volume someone else sets while it is turned down (the person in the Windows mixer, a game's own
 *    slider) wins: that becomes the new base and the reduction is dropped.
 *  - Vizor's app volume rules and game profiles set the base through the limiter (see the service), so the
 *    limiter never fights them and they never record a turned-down level as "the person's level".
 *  - The base of every app it turned down is written to limiter.json BEFORE the first change; turning the
 *    limiter off, quitting Vizor, or the next start after a crash puts each app back to exactly that level.
 *  - The max volume cap lowers the Windows master volume of the default playback device to the cap when it
 *    is above it, and puts the person's level back the same way.
 *
 * Shapes, the file schema and the pure envelope maths only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'

export const LIMITER_FILE = 'limiter.json'
export const LIMITER_FILE_VERSION = 1

/** How often the levels are read while the limiter (or the cap) is on. */
export const LIMITER_POLL_MS = 50
/** After the level drops below the threshold, the reduction is held this long before it is released. */
export const LIMITER_HOLD_MS = 150
/** After someone else changed an app's volume, the limiter leaves that app alone this long (their change wins). */
export const LIMITER_EXTERNAL_HOLDOFF_MS = 1000
/** Two volumes closer than this are the same (Windows stores a float; a slider step is 0.01). */
export const LIMITER_VOLUME_EPS = 0.006
/** A volume change smaller than this is not written (no point sending it 20 times a second). */
export const LIMITER_WRITE_STEP = 0.004
export const LIMITER_MAX_HELD = 200
export const LIMITER_MAX_CHOSEN = 50

export const LIMITER_THRESHOLD_MIN = -40
export const LIMITER_THRESHOLD_MAX = 0
export const LIMITER_REDUCTION_MIN = 3
export const LIMITER_REDUCTION_MAX = 30
export const LIMITER_RELEASE_MIN = 500
export const LIMITER_RELEASE_MAX = 3000
export const LIMITER_CAP_MIN = 10
export const LIMITER_CAP_MAX = 100

// ---- the file --------------------------------------------------------------------------------------------

const exeSchema = z
  .string()
  .min(1)
  .max(260)
  .regex(/^[^\\/:*?"<>|]+$/, 'a program file name, not a path')
  .transform((s) => s.toLowerCase())

export const limiterSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    /** all = every app making sound (Vizor and Windows system sounds excepted); chosen = only `chosen`. */
    apps: z.enum(['all', 'chosen']).default('all'),
    chosen: z.array(exeSchema).max(LIMITER_MAX_CHOSEN).default([]),
    /** The peak level (dBFS, at the person's own volume) above which an app is turned down. */
    thresholdDb: z.number().int().min(LIMITER_THRESHOLD_MIN).max(LIMITER_THRESHOLD_MAX).default(-6),
    /** Strength: the most an app is turned down, in dB. */
    reductionDb: z.number().int().min(LIMITER_REDUCTION_MIN).max(LIMITER_REDUCTION_MAX).default(12),
    /** How long the full reduction takes to come back. */
    releaseMs: z.number().int().min(LIMITER_RELEASE_MIN).max(LIMITER_RELEASE_MAX).default(1500),
    /** The max volume cap of the Windows master volume (default playback device). */
    capEnabled: z.boolean().default(false),
    capPercent: z.number().int().min(LIMITER_CAP_MIN).max(LIMITER_CAP_MAX).default(80)
  })
  .strict()
export type LimiterSettings = z.infer<typeof limiterSettingsSchema>

export const limiterSettingsPatchSchema = z
  .object({
    enabled: z.boolean(),
    apps: z.enum(['all', 'chosen']),
    chosen: z.array(exeSchema).max(LIMITER_MAX_CHOSEN),
    thresholdDb: z.number().int().min(LIMITER_THRESHOLD_MIN).max(LIMITER_THRESHOLD_MAX),
    reductionDb: z.number().int().min(LIMITER_REDUCTION_MIN).max(LIMITER_REDUCTION_MAX),
    releaseMs: z.number().int().min(LIMITER_RELEASE_MIN).max(LIMITER_RELEASE_MAX),
    capEnabled: z.boolean(),
    capPercent: z.number().int().min(LIMITER_CAP_MIN).max(LIMITER_CAP_MAX)
  })
  .partial()
  .strict()
export type LimiterSettingsPatch = z.infer<typeof limiterSettingsPatchSchema>

/** One app session the limiter manages: the person's own level, written before the first reduction. */
export const limiterHeldSchema = z
  .object({
    id: z.string().min(1).max(2000),
    exe: z.string().max(260),
    name: z.string().max(120),
    /** The person's own level, 0..1: what the session is put back to. */
    base: z.number().min(0).max(1),
    /** The lowest level the limiter can have written (base at the full reduction): a crash restore only acts between this and base. */
    floor: z.number().min(0).max(1),
    at: z.string()
  })
  .strict()
export type LimiterHeld = z.infer<typeof limiterHeldSchema>

/** The cap lowered the master volume of this device from `userLevel` to `capLevel`. */
export const limiterCapHeldSchema = z
  .object({
    deviceId: z.string().min(1).max(2000),
    userLevel: z.number().min(0).max(1),
    capLevel: z.number().min(0).max(1),
    at: z.string()
  })
  .strict()
export type LimiterCapHeld = z.infer<typeof limiterCapHeldSchema>

export const limiterFileSchema = z
  .object({
    version: z.literal(LIMITER_FILE_VERSION),
    settings: limiterSettingsSchema,
    held: z.array(limiterHeldSchema).max(LIMITER_MAX_HELD),
    capHeld: limiterCapHeldSchema.nullable()
  })
  .strict()
export type LimiterFile = z.infer<typeof limiterFileSchema>

export function createDefaultLimiterFile(): LimiterFile {
  return { version: LIMITER_FILE_VERSION, settings: limiterSettingsSchema.parse({}), held: [], capHeld: null }
}

// ---- what the page reads -----------------------------------------------------------------------------------

export interface LimiterAppNow {
  exe: string
  name: string
  /** The person's own level, 0..100. */
  basePercent: number
  /** How far it is turned down right now, in dB (0 = not at all). */
  reductionDb: number
  /** The last peak level at the person's own level, dBFS (null = silent). */
  peakDb: number | null
  /** Limited by the current settings (the app filter). */
  limited: boolean
}

export interface LimiterSnapshot {
  settings: LimiterSettings
  /** The reading loop runs (the limiter or the cap is on and the levels can be read). */
  running: boolean
  /** Why the levels cannot be read or changed right now, in plain words, or null. */
  problem: string | null
  /** limiter.json could not be read: changes are refused until it is reset. */
  loadError: string | null
  safeMode: boolean
  apps: LimiterAppNow[]
  /** The master volume cap in effect: the person's own level, and the cap (0..100), or null. */
  cap: { userPercent: number; capPercent: number } | null
  /** The master volume of the default playback device now (0..100), or null when unknown. */
  masterPercent: number | null
  /** What the start-up put back after a crash, or null. */
  note: string | null
}

// ---- the envelope (pure) ---------------------------------------------------------------------------------

export interface EnvelopeParams {
  thresholdDb: number
  /** The most the gain goes down, dB (positive). */
  reductionDb: number
  /** Time for the full reduction to come back. */
  releaseMs: number
  holdMs: number
}

export interface EnvelopeState {
  /** The current gain in dB, ≤ 0. */
  gainDb: number
  /** When the level was last above the threshold (ms), or null. */
  lastOverAt: number | null
}

export const SILENT_DB = -120

export function toDb(linear: number): number {
  return linear > 0 ? 20 * Math.log10(linear) : SILENT_DB
}

export function fromDb(db: number): number {
  return Math.pow(10, db / 20)
}

/**
 * The peak at the person's own level, from what the session meter reported. Windows' session meter reads
 * the stream after the session volume, so a session the limiter turned down reads lower by the gain: that
 * is divided back out (or the limiter would release while the sound is still loud and pump).
 */
export function levelAtBaseDb(meterPeak: number, gainDb: number): number {
  if (!(meterPeak > 0)) return SILENT_DB
  return toDb(meterPeak) - gainDb
}

/**
 * One step of the envelope. Attack: at once, down to what brings the peak to the threshold, at most
 * `reductionDb`. Release: after `holdMs` below the threshold, back up smoothly (about `releaseMs` from any
 * depth), never above 0 dB (the person's own level).
 */
export function stepEnvelope(state: EnvelopeState, levelDb: number, now: number, dtMs: number, p: EnvelopeParams): EnvelopeState {
  const over = levelDb - p.thresholdDb
  const target = over > 0 ? -Math.min(p.reductionDb, over) : 0
  if (target < state.gainDb) return { gainDb: target, lastOverAt: now }
  const lastOverAt = over > 0 ? now : state.lastOverAt
  if (state.gainDb >= 0) return { gainDb: 0, lastOverAt }
  if (lastOverAt !== null && now - lastOverAt < p.holdMs) return { gainDb: state.gainDb, lastOverAt }
  // Exponential in dB with a time constant of a fifth of the release time: any depth is back in about releaseMs.
  const next = target + (state.gainDb - target) * Math.exp(-Math.max(0, dtMs) / (p.releaseMs / 5))
  return { gainDb: next - target > -0.05 ? target : next, lastOverAt }
}

/** Is this app limited under these settings. */
export function appIsLimited(exe: string, s: Pick<LimiterSettings, 'apps' | 'chosen'>): boolean {
  if (exe === '') return false
  return s.apps === 'all' || s.chosen.includes(exe.toLowerCase())
}

export function percent(v: number): number {
  return Math.round(Math.min(1, Math.max(0, v)) * 100)
}
