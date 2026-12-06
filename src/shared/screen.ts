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

export interface ScreenState {
  current: ScreenMode | null
  /** The display's largest mode, taken as its native size. */
  native: Size | null
  rows: ResolutionRow[]
  /** What "Go back" returns to. */
  previous: Size | null
  /** An NVIDIA driver is there, so a size Windows does not list can be added as a custom resolution. */
  nvidia: boolean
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
    previous: sizeSchema.nullable()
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
