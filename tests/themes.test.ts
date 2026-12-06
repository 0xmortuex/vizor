import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAppData } from '../src/main/data-migration'
import { applySettingsPatch } from '../src/main/store'
import { settingsPatchSchema } from '../src/shared/schemas'
import { mix, rgbOf, THEME_CONTRASTS, THEME_IDS, THEME_VAR_NAMES, themeVars, themeWindowBackground, vizorPalette, type ThemeContrast, type ThemeId } from '../src/shared/themes'
import { legacyDefaultData } from './legacy-data'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('look settings in data.json', () => {
  it('a version 3 file from before the look options loads unchanged, with its dark or light theme', () => {
    for (const theme of ['dark', 'light'] as const) {
      const d = legacyDefaultData()
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-themes-test-'))
      dirs.push(dir)
      const file = path.join(dir, 'data.json')
      fs.writeFileSync(file, JSON.stringify({ ...d, settings: { ...d.settings, theme } }))
      const before = fs.readFileSync(file)
      const loaded = loadAppData(file)
      if (!loaded) throw new Error('the file did not load')
      expect(loaded.migratedFrom).toBeNull()
      expect(loaded.data.settings.theme).toBe(theme)
      expect(loaded.data.settings.uiFont).toBeUndefined()
      expect(loaded.data.settings.uiSize).toBeUndefined()
      expect(loaded.data.settings.uiStyle).toBeUndefined()
      expect(fs.readFileSync(file).equals(before)).toBe(true)
    }
  })

  it('every theme, font, size and style is saved through the settings patch', () => {
    let d = legacyDefaultData()
    for (const theme of THEME_IDS) {
      d = applySettingsPatch(d, { theme })
      expect(d.settings.theme).toBe(theme)
    }
    d = applySettingsPatch(d, { uiFont: 'bahnschrift', uiSize: 'large', uiStyle: 'hud' })
    expect(d.settings).toMatchObject({ uiFont: 'bahnschrift', uiSize: 'large', uiStyle: 'hud' })
    d = applySettingsPatch(d, { themeContrast: 'dark-cards' })
    expect(d.settings.themeContrast).toBe('dark-cards')
    expect(settingsPatchSchema.safeParse({ themeContrast: 'grey' }).success).toBe(false)
  })

  it('unknown values are refused', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'blue' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ uiFont: 'Comic Sans MS' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ uiSize: 'huge' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ uiStyle: 'round' }).success).toBe(false)
  })
})

describe('theme colours', () => {
  it("mixes like Vizor's mix()", () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mix('#202021', '#76b900', 0.03)).toBe('#232520')
    expect(() => mix('#fff', '#000000', 0.5)).toThrow()
  })

  it("'dark' and 'light' set no variables (styles.css has them); every other theme sets the same list", () => {
    expect(themeVars('dark')).toEqual({})
    expect(themeVars('light')).toEqual({})
    for (const id of THEME_IDS.filter((x) => x !== 'dark' && x !== 'light')) expect(Object.keys(themeVars(id))).toEqual([...THEME_VAR_NAMES])
  })

  it('the window background matches the page background', () => {
    expect(themeWindowBackground('dark')).toBe('#0a0c12')
    expect(themeWindowBackground('oled')).toBe('#000000')
    expect(themeWindowBackground('nvidia')).toBe(themeVars('nvidia')['--bg'])
  })
})

// ---------------------------------------------------------------- WCAG contrast of every Vizor theme
type Rgb = [number, number, number]
const lum = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: Rgb, b: Rgb): number => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (l1 + 0.05) / (l2 + 0.05)
}
const blend = (fg: Rgb, a: number, bg: Rgb): Rgb => fg.map((c, i) => Math.round(c * a + (bg[i] as number) * (1 - a))) as Rgb

function contrastPairs(id: Exclude<ThemeId, 'dark' | 'light'>, mode: ThemeContrast): { text: [string, number][]; nonText: [string, number][] } {
  const p = vizorPalette(id, mode)
  const v = themeVars(id, mode)
  const hex = (name: keyof typeof v): Rgb => {
    const c = v[name]
    if (c === undefined) throw new Error(`${id} does not set ${name}`)
    return rgbOf(c)
  }
  const [panel, raised, input, bg] = [hex('--panel'), hex('--panel-raised'), hex('--input'), hex('--bg')]
  const [text, muted, faint, accText, acc, accTxt, accHi] = [hex('--text'), hex('--text-muted'), hex('--text-faint'), hex('--accent'), hex('--accent-strong'), hex('--accent-contrast'), hex('--accent-hover')]
  const status = (['ok', 'warn', 'danger'] as const).map((k) => [k, hex(`--${k}`), p.STATUS[k].alpha] as const)
  const out: [string, number][] = []
  for (const [sname, surf] of [['panel', panel], ['raised', raised], ['input', input], ['page', bg]] as const) {
    out.push([`text on ${sname}`, ratio(text, surf)], [`muted on ${sname}`, ratio(muted, surf)], [`faint on ${sname}`, ratio(faint, surf)], [`accent on ${sname}`, ratio(accText, surf)])
    for (const [k, c] of status) out.push([`${k} on ${sname}`, ratio(c, surf)])
  }
  for (const [sname, surf] of [['panel', panel], ['raised', raised]] as const) {
    out.push([`accent badge on ${sname}`, ratio(accText, blend(accText, p.ACC_SOFT_ALPHA, surf))])
    out.push([`text on selected nav item over ${sname}`, ratio(text, blend(acc, p.ACC_SOFT_ALPHA, surf))])
    for (const [k, c, a] of status) out.push([`${k} badge on ${sname}`, ratio(c, blend(c, a, surf))], [`text on ${k} notice over ${sname}`, ratio(text, blend(c, a, surf))])
  }
  out.push(['accent text on primary button', ratio(accTxt, acc)], ['accent text on hovered primary button', ratio(accTxt, accHi)])
  const nonText: [string, number][] = [
    ['switch knob on accent', ratio(accTxt, acc)],
    ['crosshair cell on vs off', ratio(acc, input)]
  ]
  return { text: out, nonText }
}

const VIZOR_IDS = THEME_IDS.filter((x): x is Exclude<ThemeId, 'dark' | 'light'> => x !== 'dark' && x !== 'light')

describe('the two contrast variants', () => {
  it("'dark-cards' keeps the exact accent and status text of dark themes and only darkens surfaces", () => {
    for (const id of VIZOR_IDS) {
      const pale = vizorPalette(id, 'pale-text')
      const dark = vizorPalette(id, 'dark-cards')
      if (id.startsWith('light-') || id === 'warm-stone') {
        expect(dark).toEqual(pale)
        continue
      }
      expect(dark.ACC_TEXT).toBe(dark.ACC)
      expect(dark.STATUS.danger.color).toBe('#fb7185')
      expect(dark.FG).toBe(pale.FG)
    }
  })
})

describe('every Vizor theme meets WCAG AA', () => {
  it('keeps Warm Stone at the chosen medium brightness in both contrast modes', () => {
    for (const mode of THEME_CONTRASTS) {
      expect(themeWindowBackground('warm-stone', mode)).toBe('#514c44')
      expect(themeVars('warm-stone', mode)['--panel']).toBe('#615b50')
    }
  })
  for (const [id, mode] of VIZOR_IDS.flatMap((i) => THEME_CONTRASTS.map((m) => [i, m] as const))) {
    it(`${id} (${mode})`, () => {
      const { text, nonText } = contrastPairs(id, mode)
      const low = [...text.filter(([, r]) => r < 4.5), ...nonText.filter(([, r]) => r < 3)].map(([n, r]) => `${n} ${r.toFixed(2)}:1`)
      expect(low).toEqual([])
    })
  }
})
