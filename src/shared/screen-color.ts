/**
 * The Screen page's eye protection and picture filter (from Vizor): slider ranges, ready-made looks, the eye
 * protection colour, the screen colour matrix and the screen-color.json schema. Pure; the Windows side and the
 * filter engine client are in src/main/screen/.
 *
 * The filter maths itself (NVIDIA-derived) is not here: it lives in vizor-filter-engine.exe, which this app finds
 * by path and talks to over JSON lines.
 */
import { z } from 'zod'
import { VISION_PRESETS, type Mat3 } from './screen-vision' // cbfilter

export const SCREEN_COLOR_FILE = 'screen-color.json'
export const SCREEN_COLOR_FILE_VERSION = 1
export const MAX_FILTER_PROFILES = 50
export const DEFAULT_FILTER_HOTKEY = 'CommandOrControl+Shift+F'

export const FILTER_KEYS = [
  'boost',
  'tint_color',
  'tint_intensity',
  'temperature',
  'vibrance',
  'exposure',
  'contrast',
  'highlights',
  'shadows',
  'gamma',
  'sharpen',
  'clarity',
  'hdr',
  'bloom'
] as const
export type FilterKey = (typeof FILTER_KEYS)[number]
export type FilterParams = Record<FilterKey, number>
export type FilterGroup = 'boost' | 'color' | 'light' | 'details'
export type FilterMode = 'performance' | 'full'

export interface FilterSlider {
  key: FilterKey
  group: FilterGroup
  min: number
  max: number
  def: number
  step: number
}

/** Vizor's ALL list: the NVIDIA filter panel's order, ranges and defaults. */
export const FILTER_SLIDERS: readonly FilterSlider[] = [
  { key: 'boost', group: 'boost', min: 1, max: 3, def: 1.5, step: 0.1 },
  { key: 'tint_color', group: 'color', min: 0, max: 360, def: 0, step: 1 },
  { key: 'tint_intensity', group: 'color', min: 0, max: 100, def: 0, step: 1 },
  { key: 'temperature', group: 'color', min: -100, max: 100, def: 0, step: 1 },
  { key: 'vibrance', group: 'color', min: -100, max: 100, def: 0, step: 1 },
  { key: 'exposure', group: 'light', min: -100, max: 100, def: 0, step: 1 },
  { key: 'contrast', group: 'light', min: -100, max: 100, def: 0, step: 1 },
  { key: 'highlights', group: 'light', min: -100, max: 100, def: 0, step: 1 },
  { key: 'shadows', group: 'light', min: -100, max: 100, def: 0, step: 1 },
  { key: 'gamma', group: 'light', min: -100, max: 100, def: 0, step: 1 },
  { key: 'sharpen', group: 'details', min: 0, max: 100, def: 0, step: 1 },
  { key: 'clarity', group: 'details', min: -100, max: 100, def: 0, step: 1 },
  { key: 'hdr', group: 'details', min: -100, max: 100, def: 0, step: 1 },
  { key: 'bloom', group: 'details', min: 0, max: 100, def: 0, step: 1 }
]

export const sliderOf = (key: FilterKey): FilterSlider => {
  const s = FILTER_SLIDERS.find((x) => x.key === key)
  if (!s) throw new Error(`unknown filter key ${key}`)
  return s
}

export function defaultFilterParams(): FilterParams {
  return Object.fromEntries(FILTER_SLIDERS.map((s) => [s.key, s.def])) as FilterParams
}

// ---- ready-made looks (Vizor's IMG_PRESETS) -----------------------------------------------------------------------

export type LookKey = 'normal' | 'vivid' | 'dark' | 'sharp' | 'cine'
export const LOOKS: readonly { key: LookKey; over: Partial<FilterParams> }[] = [
  { key: 'normal', over: {} },
  { key: 'vivid', over: { boost: 1.1, vibrance: 50, contrast: 12 } },
  { key: 'dark', over: { boost: 1.7, shadows: -35, vibrance: 15, contrast: 8 } },
  { key: 'sharp', over: { boost: 1.3, contrast: 28, highlights: 35, shadows: -25, vibrance: 25, clarity: 35 } },
  { key: 'cine', over: { boost: 1.05, temperature: 22, contrast: 18, vibrance: 10, hdr: 35, bloom: 10 } }
]

/** A look's full settings: every slider at 0, boost at 1, then the look's own values. */
export function lookValues(over: Partial<FilterParams>): FilterParams {
  const v = Object.fromEntries(FILTER_KEYS.map((k) => [k, 0])) as FilterParams
  v.boost = 1
  return { ...v, ...over }
}

export function currentLook(p: FilterParams): LookKey | null {
  for (const l of LOOKS) {
    const v = lookValues(l.over)
    if (FILTER_KEYS.every((k) => Math.abs(p[k] - v[k]) < 1e-6)) return l.key
  }
  return null
}

// ---- performance-mode helpers (Vizor's affine_key / is_neutral) ----------------------------------------------------

/** The keys the performance fit depends on (sharpen cannot be done with a matrix). */
export const FIT_KEYS = FILTER_KEYS.filter((k) => k !== 'sharpen')

/** Cache key of a fit: the params rounded to 2 decimals, as Vizor does. */
export function affineKey(p: FilterParams): string {
  return FIT_KEYS.map((k) => (Math.round(p[k] * 100) / 100).toString()).join(',')
}

/** No visible change: every filter slider at 0 and boost at 1 (sharpen and clarity do not count in performance mode). */
export function isNeutral(p: FilterParams, perf: boolean): boolean {
  const keys = FILTER_KEYS.filter((k) => k !== 'boost' && !(perf && (k === 'sharpen' || k === 'clarity')))
  return keys.every((k) => Math.abs(p[k]) < 1e-9) && Math.abs(p.boost - 1) < 1e-9
}

// ---- eye protection ----------------------------------------------------------------------------------------------

export type Rgb = readonly [number, number, number]
export const NO_TINT: Rgb = [1, 1, 1]
export type EyePreset = 'light' | 'mid' | 'strong'
export const EYE_PRESETS: Record<EyePreset, number> = { light: 25, mid: 50, strong: 80 }

export function eyePresetOf(level: number): EyePreset | null {
  for (const [k, v] of Object.entries(EYE_PRESETS) as [EyePreset, number][]) if (v === level) return k
  return null
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)

/** Colour temperature -> (r, g, b) 0..1 (Tanner Helland's approximation, as in Vizor). */
export function kelvinRgb(k: number): Rgb {
  const t = k / 100
  const r = t <= 66 ? 1 : clamp01((329.698727446 * (t - 60) ** -0.1332047592) / 255)
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492
  const b = t >= 66 ? 1 : t <= 19 ? 0 : clamp01((138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255)
  return [r, clamp01(g / 255), b]
}

/** Eye protection strength (0-100) -> channel multipliers: warmer (6500 K -> 2700 K) and slightly dimmer. */
export function eyeRgb(level: number): Rgb {
  const t = clamp01(level / 100)
  const k = 6500 - t * (6500 - 2700)
  const ref = kelvinRgb(6500)
  const dim = 1 - 0.12 * t
  const c = kelvinRgb(k)
  return [Math.min(1, c[0] / ref[0]) * dim, Math.min(1, c[1] / ref[1]) * dim, Math.min(1, c[2] / ref[2]) * dim]
}

// ---- the screen colour matrix (Vizor's ScreenColor.matrix) --------------------------------------------------------

/** 4 rows (input R, G, B, constant) x 3 columns (output R, G, B). */
export type Affine = readonly (readonly number[])[]

export const IDENTITY_MATRIX: readonly number[] = Array.from({ length: 25 }, (_, i) => (i % 6 === 0 ? 1 : 0))

/**
 * The 5x5 row-vector matrix [R G B A 1] x M, flattened row by row: the filter first, then the colour-vision preset
 * (cbfilter), then eye protection. While the full-mode overlay runs, eye protection is done in its shader, so it is
 * left out here; the colour-vision preset stays in the matrix and so comes after the overlay's picture.
 */
export function colorMatrix(filter: Affine | null, eye: Rgb, overlayMode: boolean, vision: Mat3 | null = null): number[] {
  const M = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => (i === j ? 1 : 0)))
  if (filter !== null) {
    if (filter.length !== 4 || filter.some((r) => r.length !== 3 || r.some((v) => !Number.isFinite(v)))) throw new Error('the filter matrix must be 4 x 3 finite numbers')
    for (let i = 0; i < 4; i++) {
      const row = M[i === 3 ? 4 : i] as number[]
      for (let j = 0; j < 3; j++) row[j] = (filter[i] as readonly number[])[j] as number
    }
  }
  // cbfilter: begin (M x V, V being the column-form 3x3 transposed into the row-vector convention)
  if (vision !== null) {
    if (vision.length !== 3 || vision.some((r) => r.length !== 3 || r.some((v) => !Number.isFinite(v)))) throw new Error('the colour-vision matrix must be 3 x 3 finite numbers')
    for (let i = 0; i < 5; i++) {
      const row = M[i] as number[]
      const [a, b, c] = [row[0] as number, row[1] as number, row[2] as number]
      for (let j = 0; j < 3; j++) row[j] = a * (vision[j] as Rgb)[0] + b * (vision[j] as Rgb)[1] + c * (vision[j] as Rgb)[2]
    }
  }
  // cbfilter: end
  if (!overlayMode) {
    for (let i = 0; i < 5; i++) {
      const row = M[i] as number[]
      for (let j = 0; j < 3; j++) row[j] = (row[j] as number) * (eye[j] as number)
    }
  }
  return M.flat()
}

// ---- screen-color.json -------------------------------------------------------------------------------------------

const paramsShape = Object.fromEntries(FILTER_SLIDERS.map((s) => [s.key, z.number().min(s.min).max(s.max)])) as Record<FilterKey, z.ZodNumber>
export const filterParamsSchema = z.object(paramsShape).strict()
export const filterParamsPatchSchema = filterParamsSchema.partial()
export const filterModeSchema = z.enum(['performance', 'full'])
export const profileNameSchema = z.string().trim().min(1).max(60)

export const filterProfileSchema = z.object({ name: profileNameSchema, mode: filterModeSchema, params: filterParamsSchema }).strict()
export type FilterProfile = z.infer<typeof filterProfileSchema>

export const screenColorFileSchema = z
  .object({
    version: z.literal(SCREEN_COLOR_FILE_VERSION),
    eye: z.object({ on: z.boolean(), level: z.number().int().min(0).max(100) }).strict(),
    filter: z.object({ mode: filterModeSchema, params: filterParamsSchema }).strict(),
    profiles: z.array(filterProfileSchema).max(MAX_FILTER_PROFILES),
    /** The filter on/off hotkey; null = none. */
    hotkey: z.string().min(1).max(60).nullable(),
    /** vizor-filter-engine.exe chosen by hand; null = look in the usual places. */
    enginePath: z.string().min(1).max(1000).nullable(),
    // cbfilter: the colour-vision preset (off by default; older files get the default)
    vision: z
      .object({ on: z.boolean(), preset: z.enum(VISION_PRESETS), hotkey: z.string().min(1).max(60).nullable() })
      .strict()
      .default({ on: false, preset: 'deuteranopia', hotkey: null }),
  })
  .strict()
export type ScreenColorFile = z.infer<typeof screenColorFileSchema>

export function createDefaultScreenColorFile(): ScreenColorFile {
  return {
    version: SCREEN_COLOR_FILE_VERSION,
    eye: { on: false, level: 50 },
    filter: { mode: 'performance', params: defaultFilterParams() },
    profiles: [],
    hotkey: DEFAULT_FILTER_HOTKEY,
    enginePath: null,
    vision: { on: false, preset: 'deuteranopia', hotkey: null } // cbfilter
  }
}

// ---- what the page is sent ---------------------------------------------------------------------------------------

export type FilterEngineSource = 'setting' | 'resources' | 'dist'
export interface FilterEngineLocation {
  path: string | null
  source: FilterEngineSource | null
  tried: { source: FilterEngineSource; path: string; exists: boolean }[]
}

export interface ScreenColorState {
  file: ScreenColorFile
  filterOn: boolean
  /** The eye protection multipliers for the current level (for the page's preview swatch). */
  eyeRgb: Rgb
  /** The full-mode overlay is running (in the engine). */
  overlayRunning: boolean
  /** Why the full-mode overlay stopped or did not start; null when fine. */
  overlayError: string | null
  /** Plain sentences about the current filter (e.g. sharpen does not work in performance mode). */
  notes: string[]
  /** A full-quality performance fit is being worked out in the background. */
  fitting: boolean
  /** Goes up each time a full-quality fit arrives, so previews made from a fast fit are drawn again. */
  fitGeneration: number
  engine: FilterEngineLocation & { version: string | null; error: string | null; running: boolean }
  /** Why the filter hotkey is not active, or null. */
  hotkeyProblem: string | null
  /** Why the Windows screen colour matrix cannot be used, or null (also null before it was first needed). */
  matrixProblem: string | null
  /** cbfilter: why the colour-vision hotkey is not active, or null. */
  visionHotkeyProblem: string | null
  safeMode: boolean
  loadError: string | null
}

export interface FilterPreview {
  /** A PNG, base64. */
  png: string
  /** False while the performance mode only has its fast fit; the picture is drawn again when the full fit arrives. */
  exact: boolean
}
