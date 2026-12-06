import { describe, expect, it } from 'vitest'
import {
  BASIC_COLORS,
  BASIC_PREVIEW,
  BASIC_SHAPES,
  BASIC_SIZE,
  BASIC_THICKNESS,
  basicSpec,
  clampBasicSize,
  DEFAULT_BASIC_CHOICE,
  themeAccentColor,
  type BasicChoice
} from '../src/shared/crosshair-basic'
import { decodeShareCode, encodeShareCode } from '../src/shared/crosshair-codes'
import { DEFAULT_CROSSHAIR_SPEC } from '../src/shared/crosshair-presets'
import { crosshairSpecSchema, userCrosshairSchema } from '../src/shared/crosshair-schema'
import { buildLayout } from '../src/shared/crosshair-geometry'
import { THEME_CONTRASTS, THEME_IDS } from '../src/shared/themes'
import { i18nFor } from '../src/shared/i18n'

const en = i18nFor('en')
const accents = THEME_IDS.flatMap((id) => THEME_CONTRASTS.map((m) => themeAccentColor(id, m)))
const colors = [...BASIC_COLORS.map((c) => c.hex), ...new Set(accents)]

describe('Basic "Make your own" crosshair (xhairbasic)', () => {
  it('starts from the same crosshair as the designer', () => {
    expect(basicSpec(DEFAULT_BASIC_CHOICE)).toEqual(DEFAULT_CROSSHAIR_SPEC)
  })

  for (const shape of BASIC_SHAPES) {
    it(`${shape}: every size and thickness extreme, with every colour, is a valid spec that survives a share code`, () => {
      const sizes = [BASIC_SIZE[shape].min, BASIC_SIZE[shape].max]
      const thicknesses = [BASIC_THICKNESS.min, BASIC_THICKNESS.max]
      for (const size of sizes) {
        for (const thickness of thicknesses) {
          for (const color of colors) {
            const spec = basicSpec({ shape, size, thickness, color })
            expect(spec.style).toBe(shape)
            expect(crosshairSpecSchema.parse(spec)).toEqual(spec)
            // the same record the library stores
            expect(userCrosshairSchema.safeParse({ id: 'user-basic-test', name: 'Mine', spec }).success).toBe(true)
            expect(decodeShareCode(encodeShareCode(spec), en.t)).toEqual(spec)
            const half = buildLayout(spec).halfExtent
            expect(half).toBeGreaterThan(0)
            // the live preview shows the whole crosshair, never a cropped one
            expect(2 * half, `${shape} ${size}/${thickness}`).toBeLessThanOrEqual(Math.min(BASIC_PREVIEW.w, BASIC_PREVIEW.h))
          }
        }
      }
    })
  }

  it('size and thickness change what is drawn', () => {
    for (const shape of BASIC_SHAPES) {
      const small = basicSpec({ shape, size: BASIC_SIZE[shape].min, thickness: 2, color: '#ffffff' })
      const big = basicSpec({ shape, size: BASIC_SIZE[shape].max, thickness: 2, color: '#ffffff' })
      expect(buildLayout(big).halfExtent, shape).toBeGreaterThan(buildLayout(small).halfExtent)
    }
    const thin = basicSpec({ shape: 'cross', size: 8, thickness: 1, color: '#ffffff' })
    const thick = basicSpec({ shape: 'cross', size: 8, thickness: 6, color: '#ffffff' })
    expect(thick.thickness).toBeGreaterThan(thin.thickness)
  })

  it('the open cross and the T get a gap; the plain cross does not', () => {
    expect(basicSpec({ shape: 'cross', size: 10, thickness: 2, color: '#ffffff' }).gap).toBe(0)
    expect(basicSpec({ shape: 'gap-cross', size: 10, thickness: 2, color: '#ffffff' }).gap).toBeGreaterThan(0)
    expect(basicSpec({ shape: 't-shape', size: 10, thickness: 2, color: '#ffffff' }).gap).toBeGreaterThan(0)
  })

  it('the dot uses the size as its side and ignores the thickness', () => {
    const a = basicSpec({ shape: 'dot', size: 7, thickness: 1, color: '#ffffff' })
    expect(a.thickness).toBe(7)
    // the thickness slider is hidden for the dot, so its value does not matter (even one out of range)
    expect(basicSpec({ shape: 'dot', size: 7, thickness: 99, color: '#ffffff' })).toEqual(a)
  })

  it('raises a sentence for values out of range instead of clamping them', () => {
    expect(() => basicSpec({ shape: 'cross', size: 21, thickness: 2, color: '#ffffff' })).toThrow(/size must be a whole number from 2 to 20/)
    expect(() => basicSpec({ shape: 'cross', size: 5.5, thickness: 2, color: '#ffffff' })).toThrow(/size/)
    expect(() => basicSpec({ shape: 'ring', size: 5, thickness: 7, color: '#ffffff' })).toThrow(/thickness must be a whole number from 1 to 6/)
    expect(() => basicSpec({ shape: 'ring', size: 5, thickness: 2, color: '#FFFFFF' })).toThrow(/colour/)
    expect(() => basicSpec({ shape: 'chevron', size: 5, thickness: 2, color: '#ffffff' } as unknown as BasicChoice)).toThrow(/not one of the simple shapes/)
  })

  it('a size is brought into the new shape\'s range when the shape changes', () => {
    expect(clampBasicSize('dot', 20)).toBe(12)
    expect(clampBasicSize('cross', 1)).toBe(2)
    expect(clampBasicSize('ring', 9)).toBe(9)
  })

  it('every theme gives an accent a crosshair can use', () => {
    for (const a of accents) expect(a).toMatch(/^#[0-9a-f]{6}$/)
  })
})
