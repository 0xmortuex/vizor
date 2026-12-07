/**
 * Voice changer presets and effect values (Audio page, Voice changer tab). Pure: no Electron, no audio.
 *
 * The effects are done by vizor-voice-engine.exe 1.1.0 and newer (hello lists the "effects" feature).
 * crackle and bass are the older engine's only effects; the other values must be 0 for an older engine.
 * Which preset is chosen is not stored: it is the preset whose values equal the saved ones, else "custom".
 */
import { z } from 'zod'

/** Engine features (hello.features) this app uses. */
export type VoiceFxFeature = 'effects' | 'preview' | 'stats' | 'latency' | 'noise' | 'deepfilter' // vfxlat: latency (engine 1.2.0); noise: noise (1.3.0); dfn: deepfilter (1.4.0)

export const VOICEFX_EFFECT_KEYS = ['crackle', 'bass', 'pitch', 'robot', 'robotFreq', 'radio', 'echo', 'echoDelay'] as const
export type VoiceFxEffectKey = (typeof VOICEFX_EFFECT_KEYS)[number]
export type VoiceFxEffects = Record<VoiceFxEffectKey, number>

/** The range of each value, in the units the engine's protocol uses. */
export const VOICEFX_EFFECT_RANGES: Record<VoiceFxEffectKey, { min: number; max: number; step: number }> = {
  crackle: { min: 0, max: 100, step: 1 },
  bass: { min: 0, max: 100, step: 1 },
  /** semitones */
  pitch: { min: -12, max: 12, step: 1 },
  robot: { min: 0, max: 100, step: 1 },
  /** Hz */
  robotFreq: { min: 20, max: 300, step: 1 },
  radio: { min: 0, max: 100, step: 1 },
  echo: { min: 0, max: 100, step: 1 },
  /** ms */
  echoDelay: { min: 50, max: 1000, step: 10 }
}

const ranged = (k: VoiceFxEffectKey): z.ZodNumber => z.number().min(VOICEFX_EFFECT_RANGES[k].min).max(VOICEFX_EFFECT_RANGES[k].max)
export const voiceFxEffectSchemas = {
  crackle: ranged('crackle'),
  bass: ranged('bass'),
  pitch: ranged('pitch').int(),
  robot: ranged('robot'),
  robotFreq: ranged('robotFreq'),
  radio: ranged('radio'),
  echo: ranged('echo'),
  echoDelay: ranged('echoDelay')
} as const

/** The values the older engine (crackle and bass only) also plays: everything else off. */
export const VOICEFX_EXTRA_OFF = { pitch: 0, robot: 0, robotFreq: 60, radio: 0, echo: 0, echoDelay: 250 } as const

export const VOICEFX_PRESET_IDS = ['natural', 'robot', 'radio', 'deep', 'chipmunk', 'echo'] as const
export type VoiceFxPresetId = (typeof VOICEFX_PRESET_IDS)[number]
export type VoiceFxPresetChoice = VoiceFxPresetId | 'custom'
export const voiceFxPresetIdSchema = z.enum(VOICEFX_PRESET_IDS)

/**
 * The presets. "natural" is the voice changer's sound until now (Vizor's crackle 35 and bass 40, nothing
 * else). Deep's total shift is pitch -3 plus the bass thickening (-3 at bass 60): about -6 semitones.
 */
export const VOICEFX_PRESETS: Record<VoiceFxPresetId, VoiceFxEffects> = {
  natural: { crackle: 35, bass: 40, ...VOICEFX_EXTRA_OFF },
  robot: { crackle: 10, bass: 20, pitch: 0, robot: 85, robotFreq: 55, radio: 0, echo: 15, echoDelay: 90 },
  radio: { crackle: 45, bass: 0, pitch: 0, robot: 0, robotFreq: 60, radio: 100, echo: 0, echoDelay: 250 },
  deep: { crackle: 0, bass: 60, pitch: -3, robot: 0, robotFreq: 60, radio: 0, echo: 0, echoDelay: 250 },
  chipmunk: { crackle: 0, bass: 0, pitch: 7, robot: 0, robotFreq: 60, radio: 0, echo: 0, echoDelay: 250 },
  echo: { crackle: 0, bass: 30, pitch: 0, robot: 0, robotFreq: 60, radio: 0, echo: 60, echoDelay: 300 }
}

export function effectsOf(v: VoiceFxEffects): VoiceFxEffects {
  const out = {} as VoiceFxEffects
  for (const k of VOICEFX_EFFECT_KEYS) out[k] = v[k]
  return out
}

/** The preset whose values equal these, else "custom". */
export function presetFor(v: VoiceFxEffects): VoiceFxPresetChoice {
  for (const id of VOICEFX_PRESET_IDS) {
    const p = VOICEFX_PRESETS[id]
    if (VOICEFX_EFFECT_KEYS.every((k) => p[k] === v[k])) return id
  }
  return 'custom'
}

/**
 * True when these values sound different on an engine without the "effects" feature: an effect beyond
 * crackle and bass is on. (robotFreq and echoDelay only matter while robot or echo is on.)
 */
export function needsEffectsEngine(v: Pick<VoiceFxEffects, 'pitch' | 'robot' | 'radio' | 'echo'>): boolean {
  return v.pitch !== 0 || v.robot !== 0 || v.radio !== 0 || v.echo !== 0
}

/** The values to send to the engine: all of them, or for an older engine only crackle and bass. */
export function effectsForEngine(v: Partial<VoiceFxEffects>, features: readonly string[]): Partial<VoiceFxEffects> {
  if (features.includes('effects')) return { ...v }
  const out: Partial<VoiceFxEffects> = {}
  if (v.crackle !== undefined) out.crackle = v.crackle
  if (v.bass !== undefined) out.bass = v.bass
  return out
}

// ---- debug: the engine's numbers and the protocol log ------------------------------------------

export interface VoiceFxPreviewTiming {
  /** Time to get the sample (speaking it, or 0 when it was kept from before). */
  sampleMs: number
  cached: boolean
  /** Time to run the sample through the effects. */
  renderMs: number
  seconds: number
  /** The device the preview played on (the Windows default output). */
  output: string
  outputLatencyMs: number | null
}

export interface VoiceFxStats {
  running: boolean
  rate: number
  /** One block of the live stream, in ms. */
  blockMs: number
  /** Time the effects take per block (average, recent maximum). */
  procMsAvg: number
  procMsMax: number
  /** The pitch shifter's average extra delay (0 when it is off). */
  pitchDelayMs: number
  /** The live stream's reported device latency, null while it is stopped. */
  streamLatencyMs: { input: number; output: number } | null
  lastPreview: VoiceFxPreviewTiming | null
  // vfxlat: begin (engine 1.2.0, feature "latency"; null from older engines)
  /** The audio system the live stream uses ("WASAPI"); null when the engine does not say (1.1.0: MME). */
  hostApi: string | null
  /** The live stream's microphone-to-output delay by its own clock (pitch shifter not included); null while stopped. */
  measuredMs: number | null
  // vfxlat: end
  // noise: begin (engine 1.3.0, feature "noise"; null from older engines)
  noise: VoiceFxNoiseStats | null
  /** The engine process's CPU time since the previous stats, as a share of one core; null on the first. */
  cpuPercent: number | null
  // noise: end
}

/** noise: the noise suppression stage's numbers. */
export interface VoiceFxNoiseStats {
  on: boolean
  /** 0..100 */
  strength: number
  /** The delay it adds while on (RNNoise one 10 ms frame; dfn: DeepFilterNet 40 ms, plus 10 ms per underrun), else 0. */
  delayMs: number
  /** Time per block (average, recent maximum). */
  msAvg: number
  msMax: number
  /** RNNoise's voice probability for the last frame (0..1), null while it is not in the path. */
  speech: number | null
  // dfn: begin (engine 1.4.0; null or absent from 1.3.0)
  /** The suppressor chosen ("rnnoise" or "deepfilter"), on or not. */
  suppressor?: string | null
  /** DeepFilterNet's attenuation limit in dB (100 = no limit). */
  attenLimit?: number | null
  /** DeepFilterNet frames not finished in time since the engine started (each a 10 ms gap and 10 ms more delay). */
  underruns?: number | null
  /** How long DeepFilterNet's model took to load; null until it was first turned on. */
  loadMs?: number | null
  // dfn: end
}

/** noise: the delay noise suppression adds now (0 when off or from an older engine). */
export function noiseDelayMs(s: VoiceFxStats): number {
  return s.noise?.delayMs ?? 0
}

/** Microphone to cable, estimated: device input and output latency plus the pitch shifter's and noise suppression's delay. Null while stopped. */
export function estimatedDelayMs(s: VoiceFxStats): number | null {
  if (s.streamLatencyMs === null) return null
  return Math.round((s.streamLatencyMs.input + s.streamLatencyMs.output + s.pitchDelayMs + noiseDelayMs(s)) * 10) / 10
}

/** vfxlat: microphone to cable, measured live: the stream's own delay plus the pitch shifter's and noise suppression's. Null while stopped or from an older engine. */
export function liveDelayMs(s: VoiceFxStats): number | null {
  if (s.measuredMs === null) return null
  return Math.round((s.measuredMs + s.pitchDelayMs + noiseDelayMs(s)) * 10) / 10
}

export interface VoiceFxLogLine {
  /** ms since 1970 */
  at: number
  dir: 'in' | 'out'
  line: string
}

export interface VoiceFxDebug {
  version: string | null
  features: string[]
  stats: VoiceFxStats | null
  /** The last protocol lines both ways (level events and stats polling left out), oldest first. */
  log: VoiceFxLogLine[]
}
