/**
 * appout: which output (and input) device each app uses, the per-app choice Windows keeps for
 * Settings › Sound › Volume mixer ("App volume and device preferences"). No VB-Cable is needed:
 * Windows itself sends the app's sound to the chosen device.
 *
 * Types, the appout.json schema and pure helpers the page and the main process share. No Electron,
 * no audio, no Node here.
 *
 * appout.json holds `held`: for each app and direction Vizor changed, what Windows had BEFORE (the
 * device, or "Default"), written before the change so it can be put back exactly, also after a crash.
 * A game's choices are not stored here: they are part of the mixer's rule of that game (mixer.json,
 * the `output` of a rule line), so there is one rule system.
 */
import { z } from 'zod'
import { mixerExeSchema, type MixerRuleOutput } from './mixer'

// appout: begin
export const APPOUT_FILE = 'appout.json'
export const APPOUT_FILE_VERSION = 1
export const APPOUT_MAX_HELD = 200
export const APPOUT_MAX_APPS_SHOWN = 100

/** Windows 10 version 1803: the first build with per-app device choices. */
export const APPOUT_MIN_BUILD = 17134
/** From this build on (Windows 11 and its Insider builds) Windows answers on the newer interface; older builds on the first one. */
export const APPOUT_NEW_INTERFACE_BUILD = 21390

export const APPOUT_FLOWS = ['output', 'input'] as const
export type AppOutFlow = (typeof APPOUT_FLOWS)[number]

/** A device as Windows lists it. `id` is the endpoint id ("{0.0.0.00000000}.{…}"). */
export interface AppOutDevice {
  id: string
  name: string
}

/** A device choice: null id = "Default" (the app follows Windows' default device). */
export const appOutChoiceSchema = z
  .object({
    id: z.string().min(1).max(300).nullable(),
    name: z.string().max(120)
  })
  .strict()
export type AppOutChoice = z.infer<typeof appOutChoiceSchema>

/** A device a game's rule sends an app to: the mixer rule line's `output` (one rule system). */
export type AppOutRuleDevice = MixerRuleOutput

export const MANUAL_OWNER = 'manual'
export const GAME_OWNER = 'game:'

/** What one app had in one direction before Vizor changed it, and who wants it changed now. */
export const appOutHeldSchema = z
  .object({
    exe: mixerExeSchema,
    flow: z.enum(APPOUT_FLOWS),
    /** The app's name when it was changed (for the history and the page when it is not running). */
    name: z.string().max(120),
    /** What Windows had before the first change: put back exactly. */
    original: appOutChoiceSchema,
    /** "manual" (chosen on the page) and/or "game:<id>" (a game's rule). Empty: only waiting to be put back. */
    owners: z.array(z.string().min(1).max(100)).max(12),
    /** The choice made on the page, kept so a game's rule can be taken off without losing it. */
    manual: appOutChoiceSchema.nullable(),
    /** The app was not running when its device had to be put back: done when it is seen again. */
    pending: z.boolean(),
    at: z.string().max(40)
  })
  .strict()
export type AppOutHeld = z.infer<typeof appOutHeldSchema>

export const appOutFileSchema = z
  .object({
    version: z.number().int().min(1),
    held: z.array(appOutHeldSchema).max(APPOUT_MAX_HELD),
    /** game id -> name, for the games that hold a record (so a crash can still name them). */
    games: z.record(z.string().min(1).max(100), z.string().max(120))
  })
  .strict()
export type AppOutFile = z.infer<typeof appOutFileSchema>

export function createDefaultAppOutFile(): AppOutFile {
  return { version: APPOUT_FILE_VERSION, held: [], games: {} }
}

/** One app as the backend reads it: its audio session's process and the device Windows keeps for it. */
export interface AppOutReadApp {
  pid: number
  /** Lower-case program file name. */
  exe: string
  name: string
  playing: boolean
  /** The app's own output device id, or null for "Default". */
  output: string | null
  input: string | null
  /** Why its choice could not be read, or null. */
  error: string | null
}

export type AppOutSupport = { ok: true; variant: 'downlevel' | 'current' } | { ok: false; reason: string }

export interface AppOutReading {
  support: AppOutSupport
  outputs: AppOutDevice[]
  inputs: AppOutDevice[]
  apps: AppOutReadApp[]
}

/** One row on the page. */
export interface AppOutApp {
  exe: string
  name: string
  playing: boolean
  output: string | null
  input: string | null
  /** Changed by Vizor and not put back yet. */
  changed: boolean
  /** Chosen on the page since the app was last started: it may need a restart to move. */
  restartHint: boolean
  /** The last problem with this app (reading or changing), or null. */
  error: string | null
}

export interface AppOutState {
  supported: boolean
  /** "Not supported on this Windows version" or why it could not be read, in words; null when all is well. */
  problem: string | null
  /** Windows build number, 0 when not known. */
  build: number
  /** Which interface Windows answered on (Debug). */
  variant: 'downlevel' | 'current' | null
  outputs: AppOutDevice[]
  inputs: AppOutDevice[]
  apps: AppOutApp[]
  /** Apps still changed by Vizor. */
  changedCount: number
  /** Apps whose device is waiting to be put back the next time they open. */
  pending: { exe: string; name: string; flow: AppOutFlow }[]
  /** Games whose rule sends apps to a device now. */
  activeGames: string[]
  safeMode: boolean
}

export interface AppOutResetResult {
  changed: number
  problems: string[]
  state: AppOutState
}

/** "10.0.26100" -> 26100; 0 when it is not a Windows version string. */
export function buildOf(release: string): number {
  const m = /^\d+\.\d+\.(\d+)/.exec(release.trim())
  return m ? Number(m[1]) : 0
}

/** Does this build have per-app devices at all. */
export function buildSupported(build: number): boolean {
  return build >= APPOUT_MIN_BUILD
}

/** Which interface to try first on this build (both are tried). */
export function preferredVariant(build: number): 'downlevel' | 'current' {
  return build >= APPOUT_NEW_INTERFACE_BUILD ? 'current' : 'downlevel'
}

const RENDER_SUFFIX = '#{e6327cad-dcec-4949-ae8a-991e976a79d2}'
const CAPTURE_SUFFIX = '#{2eef81be-33fa-4800-9670-1cd474972c3f}'
const MMDEVAPI_PREFIX = '\\\\?\\SWD#MMDEVAPI#'

/** The long form Windows keeps a per-app device in ("\\?\SWD#MMDEVAPI#{id}#{interface class}"). */
export function packDeviceId(id: string, flow: AppOutFlow): string {
  return `${MMDEVAPI_PREFIX}${id}${flow === 'output' ? RENDER_SUFFIX : CAPTURE_SUFFIX}`
}

/** The endpoint id out of the long form; "" stays "" (no choice = Default). */
export function unpackDeviceId(raw: string): string {
  let s = raw
  if (s.startsWith(MMDEVAPI_PREFIX)) s = s.slice(MMDEVAPI_PREFIX.length)
  const low = s.toLowerCase()
  if (low.endsWith(RENDER_SUFFIX)) s = s.slice(0, s.length - RENDER_SUFFIX.length)
  else if (low.endsWith(CAPTURE_SUFFIX)) s = s.slice(0, s.length - CAPTURE_SUFFIX.length)
  return s
}

/** The words for a choice: the device name, or "Default". English: it goes into the change journal, which compares exact text. */
export function choiceText(c: AppOutChoice): string {
  return c.id === null ? 'Default' : c.name !== '' ? c.name : c.id
}

/** A device id as a choice, named from the list (the id itself when the device is not connected). */
export function choiceOf(id: string | null, devices: readonly AppOutDevice[]): AppOutChoice {
  if (id === null) return { id: null, name: 'Default' }
  const d = devices.find((x) => x.id.toLowerCase() === id.toLowerCase())
  return { id, name: (d?.name ?? id).slice(0, 120) }
}

export function sameDevice(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b
  return a.toLowerCase() === b.toLowerCase()
}
// appout: end
