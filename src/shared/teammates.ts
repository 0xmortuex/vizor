/**
 * Clean up teammates: noise suppression on what you HEAR from Discord (or any voice app), done by
 * vizor-voice-engine 1.5.0's second audio path (hello feature "incoming").
 *
 * How it is wired (the user does the two Windows/Discord steps; Vizor never changes either):
 *   1. A second virtual cable is installed: VB-Audio "Hi-Fi Cable" or the "VB-Cable A+B" pack. The normal
 *      "CABLE Input/Output" is the microphone path's (voice changer, microphone engine) and is never used here.
 *   2. Discord's output device is that cable's playback end ("Hi-Fi Cable Input", "CABLE-A Input").
 *   3. The engine records the cable's recording end ("Hi-Fi Cable Output", "CABLE-A Output"), runs the chosen
 *      suppressor and plays the result to a real output (default: Windows' default output if it is not a
 *      virtual cable).
 *
 * This module holds what the page and the main process share: teammates.json, the snapshot and the pure
 * device detection. No Electron, no audio.
 */
import { z } from 'zod'

export const TEAMMATES_FILE = 'teammates.json'
export const TEAMMATES_FILE_VERSION = 1
/** VB-Audio's own page for its cables (Hi-Fi Cable and the A+B pack are there); Vizor never downloads them itself. */
export const VB_AUDIO_CABLES_URL = 'https://vb-audio.com/Cable/'
/** The engine feature this needs (vizor-voice-engine 1.5.0). */
export const TEAMMATES_FEATURE = 'incoming'
export const TEAMMATES_ENGINE_VERSION = '1.5.0'

export const TEAMMATES_SUPPRESSORS = ['off', 'rnnoise', 'deepfilter'] as const
export type TeammatesSuppressor = (typeof TEAMMATES_SUPPRESSORS)[number]
export const teammatesSuppressorSchema = z.enum(TEAMMATES_SUPPRESSORS)

const deviceName = z.string().min(1).max(200)

export const teammatesFileSchema = z
  .object({
    version: z.literal(TEAMMATES_FILE_VERSION),
    /** On: started with Vizor and kept running. Saved only after a start worked. */
    enabled: z.boolean(),
    /** Standard (RNNoise) by default. */
    suppressor: teammatesSuppressorSchema,
    /** The cable's recording end; null = the first second cable found. */
    inputName: deviceName.nullable(),
    /** Where the cleaned voices play; null = Windows' default output (when it is not a virtual cable). */
    outputName: deviceName.nullable()
  })
  .strict()
export type TeammatesFile = z.infer<typeof teammatesFileSchema>

export function createDefaultTeammatesFile(): TeammatesFile {
  return { version: TEAMMATES_FILE_VERSION, enabled: false, suppressor: 'rnnoise', inputName: null, outputName: null }
}

/** What the page may change (on/off has its own channel: it starts or stops the pipeline). */
export const teammatesPatchSchema = z
  .object({
    suppressor: teammatesSuppressorSchema,
    inputName: deviceName.nullable(),
    outputName: deviceName.nullable()
  })
  .partial()
  .strict()
export type TeammatesPatch = z.infer<typeof teammatesPatchSchema>

// ---- the engine's "incoming" event ---------------------------------------------------------------

export interface TeammatesStats {
  blockMs: number
  /** Time the suppressor takes per 10 ms block (average, recent maximum). */
  procMsAvg: number
  procMsMax: number
  /** procMsAvg as a share of a block. */
  loadPercent: number
  /** The suppressor's own delay (RNNoise 10 ms, DeepFilterNet 40 ms + 10 per underrun, off 0). */
  delayMs: number
  /** Cable to output by the stream's own clock; null while stopped or before the first blocks. */
  measuredMs: number | null
  /** What this adds to what you hear: measuredMs + delayMs (device latencies when not measured yet); null while stopped. */
  addedMs: number | null
  underruns: number
  inputOverflows: number
  outputUnderflows: number
}

export interface TeammatesEngineState {
  running: boolean
  input: string | null
  output: string | null
  suppressor: TeammatesSuppressor
  error: string | null
  /** 0..1, the peak of the last block played (shows whether sound arrives from the voice app). */
  level: number
  stats: TeammatesStats
}

// ---- device detection (pure) ---------------------------------------------------------------------

export type CableKind = 'hifi' | `cable-${string}`

export interface TeammateCable {
  /** 'hifi', or 'cable-a', 'cable-b' ... */
  kind: CableKind
  /** The recording end the engine records ("Hi-Fi Cable Output ..."). */
  recording: string
  /** The playback end to choose in Discord ("Hi-Fi Cable Input ..."), null when Windows lists none. */
  playback: string | null
}

const WASAPI_PREFIX = /^\[[^\]]*\]\s*/

function cableEnd(name: string): { kind: CableKind; end: 'input' | 'output' } | null {
  const n = name.replace(WASAPI_PREFIX, '').toLowerCase()
  const hifi = /\bhi-fi cable (input|output)\b/.exec(n)
  if (hifi) return { kind: 'hifi', end: hifi[1] as 'input' | 'output' }
  const ab = /\bcable-([a-z]) (input|output)\b/.exec(n)
  if (ab) return { kind: `cable-${ab[1]}`, end: ab[2] as 'input' | 'output' }
  return null
}

/**
 * The second cables that can carry the voice app's sound, from the engine's device lists: every
 * "Hi-Fi Cable" and "CABLE-A/B/C/D" whose recording end Windows lists, Hi-Fi first, then A, B ...
 * The plain VB-Cable ("CABLE Input/Output (VB-Audio Virtual Cable)") is never one: it is the microphone's.
 */
export function detectTeammateCables(inputs: readonly string[], outputs: readonly string[]): TeammateCable[] {
  const found = new Map<CableKind, TeammateCable>()
  for (const name of inputs) {
    const c = cableEnd(name)
    if (c?.end === 'output' && !found.has(c.kind)) found.set(c.kind, { kind: c.kind, recording: name, playback: null })
  }
  for (const name of outputs) {
    const c = cableEnd(name)
    const hit = c?.end === 'input' ? found.get(c.kind) : undefined
    if (hit && hit.playback === null) hit.playback = name
  }
  const order = (k: CableKind): string => (k === 'hifi' ? '0' : `1${k}`)
  return [...found.values()].sort((a, b) => order(a.kind).localeCompare(order(b.kind)))
}

/** A virtual device that must never get the cleaned voices: any VB-Audio cable's playback end, or Windows' "Sound Mapper". */
export function isVirtualOutput(name: string): boolean {
  const n = name.replace(WASAPI_PREFIX, '').toLowerCase()
  if (n.startsWith('microsoft sound mapper')) return true
  if (/\bcable(?:-[a-z])? input\b/.test(n)) return true
  return n.includes('vb-audio') && n.includes('cable') && !/\boutput\b/.test(n)
}

/** The outputs the cleaned voices may play to: everything but the virtual ones, in Windows' order. */
export function realOutputs(outputs: readonly string[]): string[] {
  return outputs.filter((o) => !isVirtualOutput(o))
}

export type TeammatesSetupState =
  /** The engine has not listed the devices yet. */
  | 'unknown'
  /** No second cable: install Hi-Fi Cable or the A+B pack. */
  | 'noCable'
  /** The saved cable is not listed any more (uninstalled, renamed). */
  | 'cableMissing'
  /** No real output device to play to. */
  | 'noOutput'
  /** The saved output is not listed (unplugged). */
  | 'outputMissing'
  | 'ready'

export interface TeammatesSetup {
  state: TeammatesSetupState
  candidates: TeammateCable[]
  /** The cable that will be recorded (saved, or the first candidate). */
  cable: TeammateCable | null
  /** The output that will be played to. */
  output: string | null
  /** Real outputs to choose from (Advanced). */
  outputs: string[]
  /** The name that is missing, for cableMissing / outputMissing. */
  missing: string | null
}

/**
 * Which cable and output a start would use, and what is wrong if it cannot. A saved device that is gone is
 * reported (cableMissing / outputMissing), never quietly replaced by another one.
 */
export function teammatesSetup(devices: { inputs: readonly string[]; outputs: readonly string[]; defaultOutput: string | null } | null, file: Pick<TeammatesFile, 'inputName' | 'outputName'>): TeammatesSetup {
  if (devices === null) return { state: 'unknown', candidates: [], cable: null, output: null, outputs: [], missing: null }
  const candidates = detectTeammateCables(devices.inputs, devices.outputs)
  const outputs = realOutputs(devices.outputs)
  const base = { candidates, outputs }
  let cable: TeammateCable | null
  if (file.inputName !== null) {
    cable = candidates.find((c) => c.recording === file.inputName) ?? null
    if (cable === null) return { ...base, state: 'cableMissing', cable: null, output: null, missing: file.inputName }
  } else {
    cable = candidates[0] ?? null
    if (cable === null) return { ...base, state: 'noCable', cable: null, output: null, missing: null }
  }
  let output: string | null
  if (file.outputName !== null) {
    output = outputs.includes(file.outputName) ? file.outputName : null
    if (output === null) return { ...base, state: 'outputMissing', cable, output: null, missing: file.outputName }
  } else {
    const def = devices.defaultOutput
    output = def !== null && outputs.includes(def) ? def : (outputs[0] ?? null)
    if (output === null) return { ...base, state: 'noOutput', cable, output: null, missing: null }
  }
  return { ...base, state: 'ready', cable, output, missing: null }
}

// ---- the snapshot the page draws -----------------------------------------------------------------

export type TeammatesPhase = 'idle' | 'starting' | 'ready' | 'restarting' | 'stopping' | 'failed'

export interface TeammatesSnapshot {
  file: TeammatesFile
  /** teammates.json could not be read; nothing is saved until "Start fresh". */
  loadError: string | null
  /** The engine process of this feature (its own, not the voice changer's). */
  phase: TeammatesPhase
  /** The pipeline runs (cable -> suppressor -> output). */
  running: boolean
  setup: TeammatesSetup
  /** The engine's last "incoming" state (level and latency), null before the first. */
  engine: TeammatesEngineState | null
  engineVersion: string | null
  /** The running engine has the "incoming" feature; null before it has started. */
  supported: boolean | null
  /** The running engine has Standard / Strong (its "noise" / "deepfilter" features). */
  canStandard: boolean
  canStrong: boolean
  /** A plain sentence about the last thing that went wrong, or null. */
  error: string | null
  safeMode: boolean
}
