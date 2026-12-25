/**
 * The Screen page (from Vizor): the display resolution list. Pure logic and the file schema; the Windows side is
 * src/main/screen/.
 */
import { z } from 'zod'

export const SCREEN_FILE = 'screen.json'
export const SCREEN_FILE_VERSION = 1
export const MAX_RESOLUTIONS = 40

export interface Size {
  width: number
  height: number
}

/** One mode the display offers. */
export interface ScreenMode extends Size {
  refreshHz: number
}

/** A resolution on the user's list. `custom` = added by hand (Windows did not list it when it was added). */
export interface ResolutionEntry extends Size {
  favourite: boolean
  custom: boolean
}

/** A row of the page: the entry and what the display says about it now. */
export interface ResolutionRow extends ResolutionEntry {
  /** Windows lists this size now (custom ones appear here once the driver has added them). */
  available: boolean
  /** The highest refresh rate offered at this size, or null when it is not available. */
  maxHz: number | null
  /** "16:9", "4:3" ... or null for an uncommon shape. */
  aspect: string | null
  /** Narrower than the native size at the same height: the picture is stretched to fill the screen. */
  stretched: boolean
  current: boolean
}

/** A display mode exactly as it was: size, refresh rate and whether the picture was stretched to fill the screen. */
export interface ExactMode extends ScreenMode {
  stretch: boolean
}

/**
 * How NVIDIA works out the signal timing of a custom resolution. `auto` = the driver's own choice (what Vizor and
 * NVIDIA Control Panel's "Automatic" use): it only finds a timing at a rate the monitor itself lists. `cvtRb` = VESA
 * CVT with reduced blanking at the display's native size (NVIDIA Control Panel's "CVT reduced blank"), worked out
 * for any rate.
 */
export const CUSTOM_TIMINGS = ['auto', 'cvtRb'] as const
export type CustomTiming = (typeof CUSTOM_TIMINGS)[number]

/** A custom resolution NVIDIA refused when the Screen page asked for it: shown with choices until dismissed. */
export interface CustomResolutionProblem {
  size: Size
  refreshHz: number
  timing: CustomTiming
  /** The error in plain words. */
  message: string
  /** Which NVAPI call failed, its return code, and the timing used (for Debug). */
  stage: 'timing' | 'try' | 'save' | null
  code: number | null
  detail: string | null
  /** The refresh rates Windows lists at the native size, highest first. */
  nativeRates: number[]
  /** The CVT reduced-blanking timing NVIDIA works out for the failed rate (read only), or why it could not. */
  cvtRb: { ok: true; detail: string } | { ok: false; error: string } | null
}

export interface ScreenState {
  current: ScreenMode | null
  /** The display's largest mode, taken as its native size. */
  native: Size | null
  rows: ResolutionRow[]
  /** What "Go back" returns to: the exact mode when it was recorded (older files hold only the size). */
  previous: (Size & { refreshHz?: number; stretch?: boolean }) | null
  /** The last custom resolution NVIDIA refused from this page, or null. */
  customProblem: CustomResolutionProblem | null
  /** An NVIDIA driver is there, so a size Windows does not list can be added as a custom resolution. */
  nvidia: boolean
  /** Sizes Vizor added to the NVIDIA driver that Windows still lists. Vizor cannot remove them. */
  nvidiaAdded: Size[]
  /** Why the modes could not be read, or screen.json could not be loaded; null when all is well. */
  problem: string | null
  safeMode: boolean
}

const sizeSchema = z.object({ width: z.number().int().min(320).max(16384), height: z.number().int().min(200).max(16384) }).strict()

export const screenFileSchema = z
  .object({
    version: z.literal(SCREEN_FILE_VERSION),
    /** null = not chosen yet: the defaults for the display are shown. */
    resolutions: z.array(sizeSchema.extend({ favourite: z.boolean(), custom: z.boolean() }).strict()).max(MAX_RESOLUTIONS).nullable(),
    // refresh: the rate and stretch were added later; a file without them still loads (Go back then picks the highest rate).
    previous: sizeSchema.extend({ refreshHz: z.number().int().min(1).max(1000).optional(), stretch: z.boolean().optional() }).strict().nullable(),
    // uninstall: added later; a file without it still loads.
    nvidiaAdded: z.array(sizeSchema).optional()
  })
  .strict()
export type ScreenFile = z.infer<typeof screenFileSchema>

export const resolutionSizeSchema = sizeSchema

const ASPECTS: readonly [string, number][] = [
  ['16:9', 16 / 9],
  ['16:10', 16 / 10],
  ['4:3', 4 / 3],
  ['5:4', 5 / 4],
  ['21:9', 64 / 27],
  ['32:9', 32 / 9]
]

export function aspectName(width: number, height: number): string | null {
  const r = width / height
  return ASPECTS.find(([, v]) => Math.abs(r - v) < 0.005)?.[0] ?? null
}

/** The display's largest mode by area (its native size), or null when no mode was read. */
export function nativeSize(modes: readonly ScreenMode[]): Size | null {
  let best: Size | null = null
  for (const m of modes) if (!best || m.width * m.height > best.width * best.height) best = { width: m.width, height: m.height }
  return best
}

const even8 = (n: number): number => Math.round(n / 8) * 8

/**
 * The list shown before the user changes it: the native size and two common stretched sizes at the native height
 * (Vizor's defaults on a 1920x1080 display: 1920x1080, 1720x1080, 1440x1080).
 */
export function defaultResolutions(native: Size): ResolutionEntry[] {
  const h = native.height
  const sizes = [native, { width: even8((h * 1720) / 1080), height: h }, { width: even8((h * 4) / 3), height: h }]
  const out: ResolutionEntry[] = []
  for (const s of sizes) if (s.width <= native.width && !out.some((o) => o.width === s.width && o.height === s.height)) out.push({ ...s, favourite: false, custom: false })
  return out
}

/** Every refresh rate Windows lists at this size, highest first. */
export function ratesAt(modes: readonly ScreenMode[], s: Size): number[] {
  const out: number[] = []
  for (const m of modes) if (m.width === s.width && m.height === s.height && !out.includes(m.refreshHz)) out.push(m.refreshHz)
  return out.sort((a, b) => b - a)
}

export function maxHzAt(modes: readonly ScreenMode[], s: Size): number | null {
  let best: number | null = null
  for (const m of modes) if (m.width === s.width && m.height === s.height && (best === null || m.refreshHz > best)) best = m.refreshHz
  return best
}

/** The page's rows: favourites first, then the list order. */
export function buildRows(list: readonly ResolutionEntry[], modes: readonly ScreenMode[], current: ScreenMode | null, native: Size | null): ResolutionRow[] {
  const rows = list.map((e): ResolutionRow => {
    const maxHz = maxHzAt(modes, e)
    return {
      ...e,
      available: maxHz !== null,
      maxHz,
      aspect: aspectName(e.width, e.height),
      stretched: native !== null && e.height === native.height && e.width < native.width,
      current: current !== null && current.width === e.width && current.height === e.height
    }
  })
  return [...rows.filter((r) => r.favourite), ...rows.filter((r) => !r.favourite)]
}

export const sameSize = (a: Size, b: Size): boolean => a.width === b.width && a.height === b.height
