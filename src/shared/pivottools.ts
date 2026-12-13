/**
 * pivottools: the Pivot-inspired tools (Pivot by aligorgu10; Vizor's own code). Pure: schemas, constants and
 * the decisions; the Windows side is in src/main/pivottools/.
 *
 * - A resolution change from the Screen page must be kept within RES_CONFIRM_SECONDS, otherwise the mode before it
 *   comes back by itself (also after a crash or when Vizor closes during the countdown).
 * - Stretched presets: one click adds the common 4:3, 5:4 and 16:10 sizes to the resolution list.
 * - Eye protection gets an on/off hotkey.
 * - While VALORANT runs, every Vizor global hotkey is released, so those keys reach the game (Vanguard).
 * - "This PC": the graphics cards, displays and microphones found, and which features work with them.
 */
import { z } from 'zod'
import type { ExactMode, Size } from './screen'

export const PIVOT_FILE = 'pivottools.json'
export const PIVOT_FILE_VERSION = 1

/** Seconds a resolution change waits for "Keep" before it is put back. */
export const RES_CONFIRM_SECONDS = 15

const exactModeSchema = z
  .object({
    width: z.number().int().min(1).max(100000),
    height: z.number().int().min(1).max(100000),
    refreshHz: z.number().int().min(1).max(1000),
    stretch: z.boolean()
  })
  .strict()

export const pivotFileSchema = z
  .object({
    version: z.literal(PIVOT_FILE_VERSION),
    /** The eye protection on/off key; null = none. */
    eyeHotkey: z.string().min(1).max(60).nullable(),
    /** Release every Vizor global hotkey while VALORANT runs. */
    valorantPause: z.boolean(),
    /**
     * A resolution change still waiting for "Keep". Written before the change is made, so a crash in the countdown
     * is put back at the next start. `after` is null while the change is being made.
     */
    pendingRes: z
      .object({ before: exactModeSchema, after: exactModeSchema.nullable(), at: z.string().max(40), journalId: z.string().max(80) })
      .strict()
      .nullable()
  })
  .strict()
export type PivotFile = z.infer<typeof pivotFileSchema>

export function createDefaultPivotFile(): PivotFile {
  return { version: PIVOT_FILE_VERSION, eyeHotkey: null, valorantPause: true, pendingRes: null }
}

export const modeText = (m: ExactMode): string => `${m.width} x ${m.height} @ ${m.refreshHz} Hz${m.stretch ? ' (stretched)' : ''}`

export const sameExactMode = (a: ExactMode, b: ExactMode): boolean =>
  a.width === b.width && a.height === b.height && a.refreshHz === b.refreshHz && a.stretch === b.stretch

// ---- VALORANT ----------------------------------------------------------------------------------------------------

/** The game itself (lower case). vgc.exe (Vanguard's service) alone does not count: it runs without the game too. */
export const VALORANT_EXES: readonly string[] = ['valorant-win64-shipping.exe', 'valorant.exe']

export function valorantRunning(processNames: readonly string[]): boolean {
  return processNames.some((n) => VALORANT_EXES.includes(n.toLowerCase()))
}

// ---- stretched presets -------------------------------------------------------------------------------------------

export type StretchAspect = '4:3' | '5:4' | '16:10'
export interface StretchPreset extends Size {
  aspect: StretchAspect
}

const PRESET_SIZES: readonly StretchPreset[] = [
  { width: 1920, height: 1440, aspect: '4:3' },
  { width: 1440, height: 1080, aspect: '4:3' },
  { width: 1280, height: 960, aspect: '4:3' },
  { width: 1024, height: 768, aspect: '4:3' },
  { width: 1280, height: 1024, aspect: '5:4' },
  { width: 1680, height: 1050, aspect: '16:10' },
  { width: 1440, height: 900, aspect: '16:10' }
]

/** The presets that fit on this display (not wider or taller than native), largest first per aspect. */
export function stretchPresets(native: Size | null): StretchPreset[] {
  if (native === null) return []
  return PRESET_SIZES.filter((p) => p.width < native.width && p.height <= native.height)
}

// ---- what the page is sent ---------------------------------------------------------------------------------------

export interface PendingResView {
  before: ExactMode
  /** Null while the change is being made. */
  after: ExactMode | null
  /** When it is put back by itself (ms since the epoch). */
  deadline: number
}

export interface PivotState {
  eyeHotkey: string | null
  /** Why the eye protection key is not active, or null. */
  eyeHotkeyProblem: string | null
  valorantPause: boolean
  /** VALORANT is running now (null before the first look at the process list). */
  valorantRunning: boolean | null
  /** Vizor's global hotkeys are released now. */
  hotkeysPaused: boolean
  pending: PendingResView | null
  safeMode: boolean
  loadError: string | null
}

// ---- this PC -----------------------------------------------------------------------------------------------------

export type HwVendor = 'nvidia' | 'amd' | 'intel' | 'other'

export interface HwGpu {
  name: string
  vendor: HwVendor
}

export interface HwDisplay {
  device: string
  primary: boolean
  width: number
  height: number
  hz: number
  /** The highest rate the display lists at its current size. */
  maxHz: number
}

/** One read: its value, or why it failed (in words). */
export type HwRead<T> = { ok: true; value: T } | { ok: false; error: string }

export interface HardwareFacts {
  gpus: HwRead<HwGpu[]>
  displays: HwRead<HwDisplay[]>
  /** Recording devices by name. */
  mics: HwRead<string[]>
}

export const HW_FEATURES = ['eye', 'filter', 'stretch', 'customRes', 'nvprofile', 'refresh', 'mic', 'voicefx', 'crosshair'] as const
export type HwFeature = (typeof HW_FEATURES)[number]

export type HwWhy = 'readFailed' | 'nvidiaOnly' | 'noDisplay' | 'only60' | 'noMic' | 'noCable'

/** yes: works here. no: does not (the reason says why). unknown: a read failed. */
export type HwVerdict = 'yes' | 'no' | 'unknown'

export interface HwSupport {
  id: HwFeature
  verdict: HwVerdict
  /** The reason (i18n pivottools.hw.why.<why>), or null. */
  why: HwWhy | null
}

export interface HardwareSummary extends HardwareFacts {
  /** VB-Cable is installed (its recording side is listed); null when the microphones could not be read. */
  cable: boolean | null
  features: HwSupport[]
  /** When it was read (ISO). */
  at: string
}

/** VB-Cable's recording side, as Windows names it ("CABLE Output (VB-Audio Virtual Cable)"). */
export const isCableName = (name: string): boolean => /cable output|vb-audio/i.test(name)

export function vendorOfName(name: string): HwVendor {
  if (/nvidia|geforce|quadro|rtx|gtx/i.test(name)) return 'nvidia'
  if (/\bamd\b|radeon|\bati\b/i.test(name)) return 'amd'
  if (/intel/i.test(name)) return 'intel'
  return 'other'
}

/** Which features work with these facts. Pure; tests/pivottools-logic.test.ts covers it. */
export function featureSupport(f: HardwareFacts): HwSupport[] {
  const row = (id: HwFeature, verdict: HwVerdict, why: HwWhy | null = null): HwSupport => ({ id, verdict, why })
  const out: HwSupport[] = []
  // The Windows colour filter works with every graphics card.
  out.push(row('eye', 'yes'))
  out.push(row('filter', 'yes'))
  out.push(row('crosshair', 'yes'))
  out.push(f.displays.ok ? (f.displays.value.length > 0 ? row('stretch', 'yes') : row('stretch', 'no', 'noDisplay')) : row('stretch', 'unknown', 'readFailed'))
  if (!f.gpus.ok) {
    out.push(row('customRes', 'unknown', 'readFailed'))
    out.push(row('nvprofile', 'unknown', 'readFailed'))
  } else {
    const nv = f.gpus.value.some((g) => g.vendor === 'nvidia')
    out.push(nv ? row('customRes', 'yes') : row('customRes', 'no', 'nvidiaOnly'))
    out.push(nv ? row('nvprofile', 'yes') : row('nvprofile', 'no', 'nvidiaOnly'))
  }
  if (!f.displays.ok) out.push(row('refresh', 'unknown', 'readFailed'))
  else out.push(f.displays.value.some((d) => d.maxHz > 60) ? row('refresh', 'yes') : row('refresh', 'no', 'only60'))
  if (!f.mics.ok) {
    out.push(row('mic', 'unknown', 'readFailed'))
    out.push(row('voicefx', 'unknown', 'readFailed'))
  } else {
    const real = f.mics.value.filter((n) => !isCableName(n))
    const cable = f.mics.value.some(isCableName)
    out.push(real.length > 0 ? row('mic', 'yes') : row('mic', 'no', 'noMic'))
    out.push(real.length === 0 ? row('voicefx', 'no', 'noMic') : cable ? row('voicefx', 'yes') : row('voicefx', 'no', 'noCable'))
  }
  return out
}
