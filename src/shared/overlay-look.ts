/**
 * The colours and font of the in-game overlay card (src/renderer/src/overlay-view.tsx), from the app's theme.
 *
 * The card sits over any game, so its surface is the theme's card colour made translucent, and the alpha is
 * raised (from OVERLAY_MIN_ALPHA, in 2% steps) until every text colour on the card has 4.5:1 against that
 * surface over pure black and over pure white: every game picture lies between the two. The person's own
 * window opacity (settings.overlay.opacity) still applies on top, as before.
 *
 * 'classic' keeps the overlay's fixed look from before it followed the theme.
 */
import type { Settings } from './schemas'
import { contrast, isDarkTheme, mix, rgbOf, UI_FONTS, vizorPalette, type ThemeContrast, type ThemeId } from './themes'

export const OVERLAY_COLOR_MODES = ['theme', 'classic'] as const
export type OverlayColorMode = (typeof OVERLAY_COLOR_MODES)[number]

/** What the overlay window needs of the look settings (sent on 'overlay:look'). */
export type OverlayLookInput = Pick<Settings, 'theme' | 'themeContrast' | 'uiFont' | 'uiStyle'>

export function overlayLookOf(s: Settings): OverlayLookInput {
  return { theme: s.theme, themeContrast: s.themeContrast, uiFont: s.uiFont, uiStyle: s.uiStyle }
}

/** The text colours of the card: values, the labels (accent), the reasons and a lost reading. */
export const OVERLAY_TEXT_ROLES = ['text', 'label', 'muted', 'bad', 'good', 'warn'] as const // latbadge: good, warn (the present-mode badge)
export type OverlayTextRole = (typeof OVERLAY_TEXT_ROLES)[number]

export interface OverlayPalette extends Record<OverlayTextRole, string> {
  /** The card's colour (#rrggbb), drawn at `alpha`. */
  surface: string
  alpha: number
}

/** The lowest surface alpha of a themed card: still lets the game show through a little. */
export const OVERLAY_MIN_ALPHA = 0.82
export const OVERLAY_TEXT_RATIO = 4.5

/** The app's own dark and light themes (their values are in styles.css; tests/overlay-look.test.ts compares). */
const APP_THEMES: Record<'dark' | 'light', Omit<OverlayPalette, 'alpha'>> = {
  dark: { surface: '#161a25', text: '#eef0f6', label: '#a99dff', muted: '#a3abbf', bad: '#fb7185', good: '#4ade80', warn: '#fbbf24' }, // latbadge: good, warn
  light: { surface: '#ffffff', text: '#141826', label: '#4c3bd6', muted: '#48506a', bad: '#be123c', good: '#166534', warn: '#92400e' } // latbadge: good, warn
}

function themeColours(id: ThemeId, mode: ThemeContrast): Omit<OverlayPalette, 'alpha'> {
  if (id === 'dark' || id === 'light') return APP_THEMES[id]
  const p = vizorPalette(id, mode)
  return { surface: p.PANEL, text: p.FG, label: p.ACC_TEXT, muted: p.MUTED, bad: p.STATUS.danger.color, good: p.STATUS.ok.color, warn: p.STATUS.warn.color } // latbadge: good, warn
}

/**
 * The lowest contrast of `fg` against `surface` at `alpha` over anything from black to white. When `fg`'s
 * lightness lies between the two extremes some game colour matches it, so the answer is 1.
 */
export function worstContrastOverGames(fg: string, surface: string, alpha: number): number {
  const onBlack = mix('#000000', surface, alpha)
  const onWhite = mix('#ffffff', surface, alpha)
  // contrast against black grows with luminance, so it orders colours by lightness
  const light = (c: string): number => contrast(c, '#000000')
  if (light(fg) > light(onBlack) && light(fg) < light(onWhite)) return 1
  return Math.min(contrast(fg, onBlack), contrast(fg, onWhite))
}

/** The card's colours for a theme. Throws if no alpha up to a solid card makes every text readable. */
export function overlayPalette(id: ThemeId, mode: ThemeContrast = 'dark-cards'): OverlayPalette {
  const c = themeColours(id, mode)
  for (let a = Math.round(OVERLAY_MIN_ALPHA * 100); a <= 100; a += 2) {
    const alpha = a / 100
    if (OVERLAY_TEXT_ROLES.every((r) => worstContrastOverGames(c[r], c.surface, alpha) >= OVERLAY_TEXT_RATIO)) return { ...c, alpha }
  }
  throw new Error(`the overlay text of theme ${id} is not readable even on a solid card`)
}

/** The CSS variables of the card (overlay.css) and its corner style. */
export interface OverlayCardLook {
  vars: Record<`--ov-${string}`, string>
  style: 'soft' | 'hud'
}

/** The look before the overlay followed the theme. */
const CLASSIC: OverlayCardLook = {
  style: 'soft',
  vars: {
    '--ov-surface': 'rgba(8, 10, 16, 0.72)',
    '--ov-edge': 'rgba(255, 255, 255, 0.14)',
    '--ov-text': '#f2f4fa',
    '--ov-label': '#9be9f7',
    '--ov-muted': '#d6dbea',
    '--ov-bad': '#d6dbea',
    '--ov-good': '#86efac', // latbadge
    '--ov-warn': '#fcd34d', // latbadge
    '--ov-font': "'Cascadia Mono', Consolas, monospace",
    '--ov-shadow': '0 1px 2px rgba(0, 0, 0, 0.6)',
    '--ov-radius': '12px'
  }
}

function rgba(hex: string, alpha: number): string {
  return `rgba(${rgbOf(hex).join(', ')}, ${alpha})`
}

/** Everything the card draws with, for the chosen colours. */
export function overlayCardLook(look: OverlayLookInput, colors: OverlayColorMode): OverlayCardLook {
  if (colors === 'classic') return CLASSIC
  const p = overlayPalette(look.theme, look.themeContrast)
  const family = UI_FONTS[look.uiFont ?? 'segoe-var']
  const hud = look.uiStyle === 'hud'
  return {
    style: hud ? 'hud' : 'soft',
    vars: {
      '--ov-surface': rgba(p.surface, p.alpha),
      '--ov-edge': rgba(p.text, 0.16),
      '--ov-text': p.text,
      '--ov-label': p.label,
      '--ov-muted': p.muted,
      '--ov-bad': p.bad,
      '--ov-good': p.good, // latbadge
      '--ov-warn': p.warn, // latbadge
      '--ov-font': family === null ? "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif" : `'${family}', 'Segoe UI', sans-serif`,
      // a shadow helps light text; under dark text it only smudges
      '--ov-shadow': isDarkTheme(look.theme) ? '0 1px 2px rgba(0, 0, 0, 0.5)' : 'none',
      '--ov-radius': hud ? '10px' : '12px'
    }
  }
}
