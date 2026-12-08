/**
 * The voice changer and text-to-speech (Audio page, "Voice changer" tab), ported from Vizor's voice
 * page. The sound work is done by vizor-voice-engine.exe, a separate program found by path (it is
 * not part of this repository); this module holds what the page and the main process share: the
 * voicefx.json file, the snapshot the page draws and the pure helpers. No Electron, no audio here.
 */
import { z } from 'zod'
import { acceleratorSchema } from './schemas'
import { isCableLabel, isSecondCableLabel } from './sound-devices' // mate: isSecondCableLabel
import { VOICEFX_EXTRA_OFF, voiceFxEffectSchemas, type VoiceFxPresetId } from './voicefx-effects' // vfxpresets
import { isOwnCableLoop } from './micdoc' // micdoc

export const VOICEFX_FILE = 'voicefx.json'
/** 2: the preset effects (pitch, robot, robotFreq, radio, echo, echoDelay); 3: noise suppression (noise); 4: the suppressor (dfn); see VOICEFX_MIGRATIONS. */
export const VOICEFX_FILE_VERSION = 4 // dfn: 4
/** The line protocol version of vizor-voice-engine.exe this app speaks. */
export const VOICEFX_PROTOCOL = 1
export const VOICEFX_ENGINE_EXE = 'vizor-voice-engine.exe'

/** Vizor's defaults (V_SLIDERS and the monitor slider). */
export const VOICEFX_DEFAULTS = { crackle: 35, bass: 40, monitorVolume: 30 } as const
/** noise: noise suppression starts off; at full strength once turned on (engine 1.3.0, feature "noise"). */
export const VOICEFX_NOISE_DEFAULTS = { noiseSuppression: false, noiseStrength: 100 } as const
// dfn: begin (the suppressor: RNNoise "Standard" or DeepFilterNet "Strong (AI)", engine 1.4.0, feature "deepfilter")
export const VOICEFX_SUPPRESSORS = ['rnnoise', 'deepfilter'] as const
export type VoiceFxSuppressor = (typeof VOICEFX_SUPPRESSORS)[number]
/** DeepFilterNet's attenuation limit in dB: at most this much noise is taken away; 100 = no limit. */
export const VOICEFX_ATTEN_LIMIT = { min: 6, max: 100 } as const
/** Standard, and Strong with no limit once chosen: the voice sounds as before the choice existed. */
export const VOICEFX_DFN_DEFAULTS = { noiseSuppressor: 'rnnoise', noiseAttenLimit: 100 } as const satisfies { noiseSuppressor: VoiceFxSuppressor; noiseAttenLimit: number }
export const voiceFxSuppressorSchema = z.enum(VOICEFX_SUPPRESSORS)
export const voiceFxAttenLimitSchema = z.number().int().min(VOICEFX_ATTEN_LIMIT.min).max(VOICEFX_ATTEN_LIMIT.max)
// dfn: end
/** Not F6 (Vizor's key): a bare function key is taken from every other program while this app runs. */
export const VOICEFX_DEFAULT_HOTKEY = 'CommandOrControl+Shift+F6'
export const VOICEFX_MAX_PHRASES = 50
export const VOICEFX_MAX_PHRASE_CHARS = 200
export const VOICEFX_MAX_TEXT_CHARS = 2000

const deviceName = z.string().min(1).max(200)
const percent = z.number().min(0).max(100)
const rate = z.number().int().min(-10).max(10)
const phrase = z.string().trim().min(1).max(VOICEFX_MAX_PHRASE_CHARS)

export const voiceFxFileSchema = z
  .object({
    version: z.literal(VOICEFX_FILE_VERSION),
    inputName: deviceName.nullable(),
    /** null: the cable ("CABLE Input") when the engine lists one. */
    outputName: deviceName.nullable(),
    crackle: percent,
    bass: percent,
    // vfxpresets: begin (the preset effects; voicefx-effects.ts)
    pitch: voiceFxEffectSchemas.pitch,
    robot: voiceFxEffectSchemas.robot,
    robotFreq: voiceFxEffectSchemas.robotFreq,
    radio: voiceFxEffectSchemas.radio,
    echo: voiceFxEffectSchemas.echo,
    echoDelay: voiceFxEffectSchemas.echoDelay,
    // vfxpresets: end
    // noise: begin (RNNoise on the microphone before the effects; independent of the preset)
    noiseSuppression: z.boolean(),
    /** How much of the cleaned voice replaces the untouched one (100 = all). */
    noiseStrength: percent,
    // noise: end
    // dfn: begin (which suppressor noiseSuppression uses; the strength is RNNoise's, the attenuation limit DeepFilterNet's)
    noiseSuppressor: voiceFxSuppressorSchema,
    noiseAttenLimit: voiceFxAttenLimitSchema,
    // dfn: end
    monitorVolume: percent,
    ttsVoice: z.string().min(1).max(200).nullable(),
    ttsRate: rate,
    /** Text-to-speech also plays on the Windows default output ("Ben de duyayım"). */
    ttsHear: z.boolean(),
    phrases: z.array(phrase).max(VOICEFX_MAX_PHRASES),
    /** The global key that starts and stops the voice changer. null = none. */
    hotkey: acceleratorSchema.nullable(),
    /** vizor-voice-engine.exe chosen by hand; null = the usual places. */
    enginePath: z.string().min(1).max(500).nullable()
  })
  .strict()
export type VoiceFxFile = z.infer<typeof voiceFxFileSchema>

export function createDefaultVoiceFxFile(): VoiceFxFile {
  return {
    version: VOICEFX_FILE_VERSION,
    inputName: null,
    outputName: null,
    crackle: VOICEFX_DEFAULTS.crackle,
    bass: VOICEFX_DEFAULTS.bass,
    ...VOICEFX_EXTRA_OFF, // vfxpresets
    ...VOICEFX_NOISE_DEFAULTS, // noise
    ...VOICEFX_DFN_DEFAULTS, // dfn
    monitorVolume: VOICEFX_DEFAULTS.monitorVolume,
    ttsVoice: null,
    ttsRate: 0,
    ttsHear: true,
    phrases: [],
    hotkey: VOICEFX_DEFAULT_HOTKEY,
    enginePath: null
  }
}

/** What the page may change in one call (the phrases, the hotkey and the monitor have their own channels). */
export const voiceFxPatchSchema = z
  .object({
    inputName: deviceName,
    outputName: deviceName,
    crackle: percent,
    bass: percent,
    // vfxpresets: begin
    pitch: voiceFxEffectSchemas.pitch,
    robot: voiceFxEffectSchemas.robot,
    robotFreq: voiceFxEffectSchemas.robotFreq,
    radio: voiceFxEffectSchemas.radio,
    echo: voiceFxEffectSchemas.echo,
    echoDelay: voiceFxEffectSchemas.echoDelay,
    // vfxpresets: end
    noiseSuppression: z.boolean(), // noise
    noiseStrength: percent, // noise
    noiseSuppressor: voiceFxSuppressorSchema, // dfn
    noiseAttenLimit: voiceFxAttenLimitSchema, // dfn
    monitorVolume: percent,
    ttsVoice: z.string().min(1).max(200),
    ttsRate: rate,
    ttsHear: z.boolean(),
    enginePath: z.string().min(1).max(500).nullable()
  })
  .partial()
  .strict()
export type VoiceFxPatch = z.infer<typeof voiceFxPatchSchema>

export const voiceFxSpeakSchema = z.string().trim().min(1).max(VOICEFX_MAX_TEXT_CHARS)
export const voiceFxPhraseSchema = phrase

// ---- state the main process sends ----------------------------------------------------------------

export type VoiceFxPhase = 'idle' | 'starting' | 'ready' | 'restarting' | 'stopping' | 'failed'

export interface VoiceFxVoice {
  name: string
  /** sapi = the classic Windows voices, winrt = the newer ones. */
  engine: 'sapi' | 'winrt'
  /** BCP-47 tag reported by Windows. Older engine builds may omit it. */
  language?: string
}

export type VoiceFxLanguage = 'all' | 'en' | 'tr'

export function voicesForLanguage(voices: readonly VoiceFxVoice[], language: VoiceFxLanguage): VoiceFxVoice[] {
  return voices.filter((voice) => language === 'all' || voice.language?.split('-')[0]?.toLowerCase() === language)
}

export interface VoiceFxDevices {
  inputs: string[]
  outputs: string[]
  defaultInput: string | null
  defaultOutput: string | null
}

export interface VoiceFxEngineLocation {
  path: string | null
  source: 'setting' | 'resources' | 'dist' | null
  tried: { source: 'setting' | 'resources' | 'dist'; path: string; exists: boolean }[]
}

export interface VoiceFxSnapshot {
  file: VoiceFxFile
  /** voicefx.json could not be read; nothing is saved until "Keep a copy and start fresh". */
  loadError: string | null
  phase: VoiceFxPhase
  /** The voice changer is on (microphone -> effects -> output). */
  running: boolean
  /** "Hear yourself" is on. */
  monitoring: boolean
  speaking: boolean
  /** The output the voice changer and text-to-speech send to: the saved one, else the cable. */
  output: string | null
  devices: VoiceFxDevices | null
  voices: VoiceFxVoice[] | null
  /** A plain sentence about the last thing that went wrong, or null. */
  error: string | null
  engine: VoiceFxEngineLocation
  engineVersion: string | null
  /** Why the hotkey is not active (taken, reserved, safe mode), or null. */
  hotkeyProblem: string | null
  safeMode: boolean
  // vfxpresets: begin
  /** The engine's hello.features ([] for an engine older than 1.1.0, or before it started). */
  engineFeatures: string[]
  /** The preset whose preview is playing, or null. */
  previewing: VoiceFxPresetId | null
  /** The preview sample is spoken and kept by the engine (the next preview starts at once). */
  sampleReady: boolean
  // vfxpresets: end
  /** noise: why the running engine has no noise suppression (its hello.noiseError), or null. */
  noiseError: string | null
  /** dfn: why the running engine has no Strong suppression (its hello.deepfilterError), or null. */
  deepfilterError: string | null
}

export interface VoiceFxLevel {
  /** 0..1, the peak of the last block the engine processed. */
  level: number
}

/**
 * The output to use: the saved one, else the first cable on the list ("CABLE Input"), else none.
 * micdoc: the automatic choice never is the cable whose recording end is the chosen microphone (`input`).
 */
export function resolveVoiceFxOutput(saved: string | null, outputs: readonly string[] | null, input: string | null = null): string | null {
  if (saved !== null) return saved
  if (outputs === null) return null
  const usable = outputs.filter((o) => !isSecondCableLabel(o) && (input === null || !isOwnCableLoop(input, o))) // mate: never Clean up teammates' cable; micdoc: nor a loop
  return usable.find((o) => o.toLowerCase().includes('cable input')) ?? usable.find((o) => isCableLabel(o)) ?? null
}

/** True when the engine lists the virtual cable's playback side. */
export function voiceFxHasCable(outputs: readonly string[]): boolean {
  return outputs.some((o) => isCableLabel(o) && !isSecondCableLabel(o)) // mate: a second cable is not the microphone's
}

/**
 * Add a saved phrase (Vizor's "Hazır cümleler"): trimmed, no duplicates. Null when the list is full
 * (VOICEFX_MAX_PHRASES); the caller says so.
 */
export function addPhrase(phrases: readonly string[], text: string): string[] | null {
  const p = voiceFxPhraseSchema.parse(text)
  if (phrases.includes(p)) return [...phrases]
  if (phrases.length >= VOICEFX_MAX_PHRASES) return null
  return [...phrases, p]
}

export function removePhrase(phrases: readonly string[], text: string): string[] {
  return phrases.filter((p) => p !== text)
}
