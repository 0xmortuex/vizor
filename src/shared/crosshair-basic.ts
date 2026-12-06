/**
 * xhairbasic: the Basic "Make your own" crosshair. A few plain choices (shape, size, thickness, colour)
 * turned into an ordinary CrosshairSpec, the same one the designer edits and share codes carry. There is
 * no second format: what this makes is saved, shown, opened in the designer and shared like any other.
 *
 * No zod here (the renderer imports it); tests/crosshair-basic.test.ts validates every result with
 * crosshairSpecSchema and round-trips it through a share code.
 */
import { CROSSHAIR_LIMITS, type CrosshairSpec, type CrosshairStyle } from './crosshair-schema'
import { COLOR_PALETTE, DEFAULT_CROSSHAIR_SPEC } from './crosshair-presets'
import { themeSwatch, type ThemeContrast, type ThemeId } from './themes'

/** The shapes offered in Basic: dot, cross, cross with a gap, circle, T. */
export const BASIC_SHAPES = ['dot', 'cross', 'gap-cross', 'ring', 't-shape'] as const satisfies readonly CrosshairStyle[]
export type BasicShape = (typeof BASIC_SHAPES)[number]

/**
 * The size slider's range per shape, in pixels: the dot's side, the arm length, or the circle's radius.
 * All inside CROSSHAIR_LIMITS.
 */
export const BASIC_SIZE: Record<BasicShape, { min: number; max: number }> = {
  dot: { min: 1, max: 12 },
  cross: { min: 2, max: 20 },
  'gap-cross': { min: 2, max: 20 },
  ring: { min: 2, max: 20 },
  't-shape': { min: 2, max: 20 }
}

/** The thickness slider's range in pixels (not used by the dot, whose size is its thickness). */
export const BASIC_THICKNESS = { min: 1, max: 6 } as const

/** The swatches offered besides the theme's accent (ids of COLOR_PALETTE; black is left out: it vanishes in its own outline). */
export const BASIC_COLOR_IDS = ['white', 'green', 'cyan', 'yellow', 'red', 'pink'] as const
export const BASIC_COLORS = BASIC_COLOR_IDS.map((id) => {
  const c = COLOR_PALETTE.find((p) => p.id === id)
  if (!c) throw new Error(`crosshair-basic: the colour "${id}" is not in COLOR_PALETTE`)
  return c
})

export interface BasicChoice {
  shape: BasicShape
  size: number
  thickness: number
  /** #rrggbb, lower case. */
  color: string
}

/** What the card starts with: the same open cross as the designer's default. */
export const DEFAULT_BASIC_CHOICE: BasicChoice = { shape: 'gap-cross', size: 6, thickness: 2, color: DEFAULT_CROSSHAIR_SPEC.color }

/** The live preview: a fixed zoom, and a view (in crosshair pixels) that fits the largest choice. */
export const BASIC_PREVIEW = { zoom: 3, w: 120, h: 84 } as const

const HEX = /^#[0-9a-f]{6}$/

/** A size kept inside the shape's range (used when the shape changes). */
export function clampBasicSize(shape: BasicShape, size: number): number {
  const r = BASIC_SIZE[shape]
  return Math.min(r.max, Math.max(r.min, Math.round(size)))
}

/** The gap between the centre and the arms of the open cross and the T: grows with the size. */
export function basicGap(size: number): number {
  return Math.min(CROSSHAIR_LIMITS.gap.max, Math.max(1, Math.round((size * 2) / 3)))
}

/** The full crosshair for a choice. Raises a sentence when a value is out of range; nothing is clamped silently. */
export function basicSpec(c: BasicChoice): CrosshairSpec {
  if (!(BASIC_SHAPES as readonly string[]).includes(c.shape)) throw new Error(`The shape "${String(c.shape)}" is not one of the simple shapes.`)
  const r = BASIC_SIZE[c.shape]
  if (!Number.isInteger(c.size) || c.size < r.min || c.size > r.max) throw new Error(`The size must be a whole number from ${r.min} to ${r.max} pixels, not ${c.size}.`)
  if (c.shape !== 'dot' && (!Number.isInteger(c.thickness) || c.thickness < BASIC_THICKNESS.min || c.thickness > BASIC_THICKNESS.max)) {
    throw new Error(`The thickness must be a whole number from ${BASIC_THICKNESS.min} to ${BASIC_THICKNESS.max} pixels, not ${c.thickness}.`)
  }
  if (!HEX.test(c.color)) throw new Error(`The colour must look like #00ff66, not "${c.color}".`)
  const base: CrosshairSpec = { ...DEFAULT_CROSSHAIR_SPEC, outline: { ...DEFAULT_CROSSHAIR_SPEC.outline }, centerDot: { ...DEFAULT_CROSSHAIR_SPEC.centerDot, enabled: false }, color: c.color }
  switch (c.shape) {
    case 'dot':
      // the dot's side is its thickness (see crosshair-schema.ts)
      return { ...base, style: 'dot', thickness: c.size, armLength: 0, gap: 0 }
    case 'cross':
      return { ...base, style: 'cross', armLength: c.size, thickness: c.thickness, gap: 0 }
    case 'ring':
      return { ...base, style: 'ring', armLength: c.size, thickness: c.thickness, gap: 0 }
    case 'gap-cross':
    case 't-shape':
      return { ...base, style: c.shape, armLength: c.size, thickness: c.thickness, gap: basicGap(c.size) }
  }
}

/** The theme's accent as a crosshair colour (#rrggbb). Raises if a theme ever gives something else. */
export function themeAccentColor(theme: ThemeId, contrast: ThemeContrast | undefined): string {
  const accent = themeSwatch(theme, contrast).accent.toLowerCase()
  if (!HEX.test(accent)) throw new Error(`The theme "${theme}" has an accent colour a crosshair cannot use (${accent}).`)
  return accent
}
