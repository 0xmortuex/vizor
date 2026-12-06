/**
 * ovtheme: the in-game overlay card follows the app's theme (src/shared/overlay-look.ts) and stays readable
 * over any game, and the soundboard overlay (sboverlay.css, which uses the theme variables) is readable too.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { overlayCardLook, overlayPalette, OVERLAY_MIN_ALPHA, OVERLAY_TEXT_RATIO, OVERLAY_TEXT_ROLES, worstContrastOverGames } from '../src/shared/overlay-look'
import { settingsPatchSchema, settingsSchema } from '../src/shared/schemas'
import { contrast, mix, rgbOf, THEME_CONTRASTS, THEME_IDS, themeVars, type ThemeContrast, type ThemeId } from '../src/shared/themes'

const STYLES = fs.readFileSync(path.join(__dirname, '../src/renderer/src/styles.css'), 'utf8')

/** The variables of a styles.css block (':root' or "[data-theme='light']"). */
function cssBlock(selector: string): Record<string, string> {
  const start = STYLES.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`no ${selector} block in styles.css`)
  const body = STYLES.slice(start, STYLES.indexOf('}', start))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1] as string, (m[2] as string).trim()]))
}

/** A CSS colour (#rrggbb or rgba()) painted over the solid `under`. */
function solid(css: string, under: string): string {
  if (css.startsWith('#')) return css
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(css)
  if (!m) throw new Error(`cannot read colour ${css}`)
  const hex = '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')
  return mix(under, hex, Number(m[4]))
}

/** The theme variables the overlays use, as the main window has them. */
function vars(id: ThemeId, mode: ThemeContrast): Record<string, string> {
  if (id === 'dark') return cssBlock(':root')
  if (id === 'light') return { ...cssBlock(':root'), ...cssBlock("[data-theme='light']") }
  return themeVars(id, mode) as Record<string, string>
}

describe('in-game overlay card: theme colours', () => {
  for (const mode of THEME_CONTRASTS) {
    for (const id of THEME_IDS) {
      it(`${id} (${mode}): every text is >= 4.5:1 on the card over any game`, () => {
        const p = overlayPalette(id, mode)
        expect(p.alpha).toBeGreaterThanOrEqual(OVERLAY_MIN_ALPHA)
        expect(p.alpha).toBeLessThanOrEqual(1)
        for (const role of OVERLAY_TEXT_ROLES) {
          for (const game of ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff']) {
            expect(contrast(p[role], mix(game, p.surface, p.alpha)), `${role} over ${game}`).toBeGreaterThanOrEqual(OVERLAY_TEXT_RATIO)
          }
        }
      })
    }
  }

  it("uses the main window's colours: the theme's card, text, accent, muted and problem colours", () => {
    for (const mode of THEME_CONTRASTS) {
      for (const id of THEME_IDS) {
        const v = vars(id, mode)
        const p = overlayPalette(id, mode)
        expect(p.text).toBe(v['--text'])
        expect(p.label).toBe(v['--accent'])
        expect(p.muted).toBe(v['--text-muted'])
        expect(p.bad).toBe(v['--danger'])
        expect(p.surface).toBe(id === 'dark' || id === 'light' ? v['--panel-solid'] : v['--panel'])
      }
    }
  })

  it('a text colour as light as some game picture is never counted as readable', () => {
    expect(worstContrastOverGames('#808080', '#202020', 0.5)).toBe(1)
    expect(worstContrastOverGames('#ffffff', '#000000', 1)).toBeCloseTo(21)
  })

  it("the card's CSS: colours, font and corners follow the look; Classic is the old fixed look", () => {
    const themed = overlayCardLook({ theme: 'light-blue', uiFont: 'bahnschrift', uiStyle: 'hud' }, 'theme')
    const p = overlayPalette('light-blue')
    expect(themed.style).toBe('hud')
    expect(themed.vars['--ov-text']).toBe(p.text)
    expect(themed.vars['--ov-surface']).toBe(`rgba(${rgbOf(p.surface).join(', ')}, ${p.alpha})`)
    expect(themed.vars['--ov-font']).toContain('Bahnschrift')
    expect(themed.vars['--ov-shadow']).toBe('none')
    expect(overlayCardLook({ theme: 'ocean' }, 'theme').style).toBe('soft')

    const classic = overlayCardLook({ theme: 'light-blue', uiFont: 'bahnschrift', uiStyle: 'hud' }, 'classic')
    expect(classic.style).toBe('soft')
    expect(classic.vars).toMatchObject({ '--ov-surface': 'rgba(8, 10, 16, 0.72)', '--ov-text': '#f2f4fa', '--ov-label': '#9be9f7', '--ov-muted': '#d6dbea' })
    expect(classic.vars['--ov-font']).toContain('Cascadia Mono')
  })

  it('the choice is saved with the overlay settings; absent means Match my theme', () => {
    const overlay = { hotkey: 'Alt+F1', position: 'top-left', opacity: 0.9, showFps: true, showPing: true, showCpu: true, showGpu: true, showClock: true } as const
    expect(settingsSchema.shape.overlay.parse(overlay).colors).toBeUndefined()
    expect(settingsPatchSchema.safeParse({ overlay: { ...overlay, colors: 'classic' } }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ overlay: { ...overlay, colors: 'neon' } }).success).toBe(false)
  })
})

describe('soundboard overlay: theme colours', () => {
  for (const mode of THEME_CONTRASTS) {
    for (const id of THEME_IDS) {
      it(`${id} (${mode}): its text is >= 4.5:1 on the card and on a pad`, () => {
        const v = vars(id, mode)
        const card = v['--panel-solid'] as string
        const pad = solid(v['--panel-raised'] as string, card)
        // .sbo-title / .sbo-name: --text; .sbo-hint / .sbo-note / .sbo-empty: --text-muted; .sbo-key: --accent; a problem: --danger
        for (const name of ['--text', '--text-muted', '--danger']) expect(contrast(v[name] as string, card), `${name} on the card`).toBeGreaterThanOrEqual(4.5)
        for (const name of ['--text', '--text-muted', '--accent']) expect(contrast(v[name] as string, pad), `${name} on a pad`).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})
