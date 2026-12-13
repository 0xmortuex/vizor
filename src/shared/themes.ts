/**
 * Colour themes, font, size and style of the main window (ported from Vizor's look options).
 *
 * 'dark' and 'light' are the app's own two themes: their colours live in styles.css (:root and
 * [data-theme='light']) and nothing here overrides them. The other twelve are Vizor's themes. Each
 * is Vizor's base palette (dark or light) plus an accent, a lighter hover accent, the text colour that
 * sits on the accent, and a tint: how much of the accent is mixed into the neutral greys, so every
 * theme gets a grey in its own tone (Vizor's _theme()). themeVars() maps that onto the CSS variables
 * of styles.css; the renderer sets them on <html> (src/renderer/src/appearance.ts).
 *
 * Text colours that fall below WCAG AA on a Vizor surface are lightened or darkened until they pass
 * (readable()); tests/themes.test.ts checks every Vizor theme again.
 */

export const THEME_IDS = ['warm-stone', 'dark', 'light', 'nvidia', 'ocean', 'purple', 'red', 'amber', 'oled', 'teal', 'pink', 'gold', 'light-green', 'light-blue', 'light-purple', 'winter', 'christmas', 'light-ice'] as const // pivotlook: the three winter themes
export type ThemeId = (typeof THEME_IDS)[number]

/** Vizor's colour roles that Vizor uses. BG: page, PANEL: card, PANEL2: wells and inputs, RAISE: raised surface. */
interface BasePalette {
  BG: string
  PANEL: string
  PANEL2: string
  RAISE: string
  BORDER: string
  TRACK: string
  FG: string
  MUTED: string
  DIM: string
}

const DARK: BasePalette = { BG: '#202021', PANEL: '#29292b', PANEL2: '#222224', RAISE: '#38383b', BORDER: '#333337', TRACK: '#6b6b71', FG: '#e4e4e7', MUTED: '#a6a6ac', DIM: '#77777d' }
const LIGHT: BasePalette = { BG: '#f4f4f5', PANEL: '#ffffff', PANEL2: '#f3f3f5', RAISE: '#ffffff', BORDER: '#e0e0e3', TRACK: '#8c8c92', FG: '#1b1b1e', MUTED: '#5b5b61', DIM: '#8b8b91' }

interface VizorTheme {
  dark: boolean
  /** Accent, its hover shade, and the text colour on an accent background. */
  acc: string
  accHi: string
  accTxt: string
  /** How much of the accent is mixed into the neutral colours (0..1). */
  tint: number
  /** Colours set directly instead of derived (OLED black). */
  over?: Partial<BasePalette>
  /** Keep a deliberately medium-tone palette; adjust text instead of darkening it. */
  preserveSurfaces?: boolean
}

const VIZOR: Record<Exclude<ThemeId, 'dark' | 'light'>, VizorTheme> = {
  'warm-stone': {
    dark: true, acc: '#e1caa2', accHi: '#ead9ba', accTxt: '#332a1e', tint: 0, preserveSurfaces: true,
    over: { BG: '#514c44', PANEL: '#615b50', PANEL2: '#464139', RAISE: '#696256', BORDER: '#948a78', TRACK: '#bcb2a0', FG: '#faf7f0', MUTED: '#e5dfd3', DIM: '#d2c8b7' }
  },
  nvidia: { dark: true, acc: '#76b900', accHi: '#87cc10', accTxt: '#0b1100', tint: 0.03 },
  ocean: { dark: true, acc: '#4d9cff', accHi: '#6aafff', accTxt: '#03101f', tint: 0.06 },
  purple: { dark: true, acc: '#a97bff', accHi: '#bb95ff', accTxt: '#12061f', tint: 0.06 },
  red: { dark: true, acc: '#ff5465', accHi: '#ff7180', accTxt: '#1f0407', tint: 0.05 },
  amber: { dark: true, acc: '#ff9e2f', accHi: '#ffb45c', accTxt: '#1f1000', tint: 0.05 },
  oled: {
    dark: true,
    acc: '#ededed',
    accHi: '#ffffff',
    accTxt: '#000000',
    tint: 0,
    over: { BG: '#000000', PANEL: '#0f0f10', PANEL2: '#070708', RAISE: '#232325', BORDER: '#212123' }
  },
  teal: { dark: true, acc: '#2ec4b6', accHi: '#4fd6c9', accTxt: '#03201d', tint: 0.06 },
  pink: { dark: true, acc: '#ff6fae', accHi: '#ff8cbf', accTxt: '#22040f', tint: 0.05 },
  gold: { dark: true, acc: '#e8b923', accHi: '#f2ca4a', accTxt: '#1f1700', tint: 0.04 },
  'light-green': { dark: false, acc: '#3f7d00', accHi: '#4a8f05', accTxt: '#ffffff', tint: 0.02 },
  'light-blue': { dark: false, acc: '#1f6fd1', accHi: '#2e7fe0', accTxt: '#ffffff', tint: 0.035 },
  'light-purple': { dark: false, acc: '#7447d6', accHi: '#8257e3', accTxt: '#ffffff', tint: 0.035 },
  // pivotlook: begin (winter themes, inspired by Pivot; snow falls by default with these, src/shared/snow.ts)
  winter: {
    dark: true, acc: '#8fd3ff', accHi: '#b3e2ff', accTxt: '#04131f', tint: 0,
    over: { BG: '#111b27', PANEL: '#182434', PANEL2: '#131d2a', RAISE: '#22324a', BORDER: '#26374d', TRACK: '#3d5069', FG: '#e7f1fb', MUTED: '#a8b9cb', DIM: '#7588a0' }
  },
  christmas: {
    dark: true, acc: '#ff6b78', accHi: '#ff8a94', accTxt: '#1a0306', tint: 0,
    over: { BG: '#0f1d16', PANEL: '#16291f', PANEL2: '#112219', RAISE: '#1f3529', BORDER: '#2a4434', TRACK: '#4d6b58', FG: '#eef5ef', MUTED: '#adc4b3', DIM: '#7d9786' }
  },
  'light-ice': {
    dark: false, acc: '#1c6fae', accHi: '#2a7dbd', accTxt: '#ffffff', tint: 0,
    over: { BG: '#e9f1f8', PANEL: '#ffffff', PANEL2: '#eff5fa', RAISE: '#ffffff', BORDER: '#d2e0ec', TRACK: '#8a9cb0', FG: '#0f1b28', MUTED: '#4a5b6e', DIM: '#7a8ba0' }
  }
  // pivotlook: end
}

/** pivotlook: the winter themes, shown in their own group in Settings; snow falls by default with them. */
export const WINTER_THEME_IDS = ['winter', 'christmas', 'light-ice'] as const satisfies readonly ThemeId[]
export function isWinterTheme(id: ThemeId): boolean {
  return (WINTER_THEME_IDS as readonly ThemeId[]).includes(id)
}

export function isDarkTheme(id: ThemeId): boolean {
  if (id === 'dark') return true
  if (id === 'light') return false
  return VIZOR[id].dark
}

export function rgbOf(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a #rrggbb colour: ${hex}`)
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}

/** a + (b - a) * t per channel, as Vizor's mix(). */
export function mix(a: string, b: string, t: number): string {
  const x = rgbOf(a)
  const y = rgbOf(b)
  return '#' + x.map((v, i) => Math.round(v + ((y[i] as number) - v) * t).toString(16).padStart(2, '0')).join('')
}

function rgba(hex: string, alpha: number): string {
  return `rgba(${rgbOf(hex).join(', ')}, ${alpha})`
}

/** `fg` at `alpha` over `bg`, as the browser paints a translucent colour. */
function over(fg: string, alpha: number, bg: string): string {
  return mix(bg, fg, alpha)
}

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * `fg`, or the first 5% step from it towards white (dark themes) or black (light themes) that has 4.5:1
 * (WCAG AA body text) on every background `backs` gives for it. Vizor's surfaces are lighter than the
 * app's own dark theme, so some text colours (Vizor's DIM, the app's status colours, a few accents on the
 * raised surface and on their own tinted badges) need this. Throws if even white/black does not reach it.
 */
export function readable(fg: string, backs: (c: string) => string[], dark: boolean): string {
  for (let step = 0; step <= 20; step++) {
    const c = mix(fg, dark ? '#ffffff' : '#000000', step / 20)
    if (backs(c).every((b) => contrast(c, b) >= 4.5)) return c
  }
  throw new Error(`no readable shade of ${fg}`)
}

/** The app's status colours (styles.css) and the alpha of their tinted backgrounds, per base. */
const STATUS = {
  dark: { ok: ['#4ade80', 0.14], warn: ['#fbbf24', 0.14], danger: ['#fb7185', 0.14] },
  light: { ok: ['#166534', 0.1], warn: ['#92400e', 0.12], danger: ['#be123c', 0.1] }
} as const

type VizorId = Exclude<ThemeId, 'dark' | 'light'>

/**
 * How a dark Vizor theme reaches 4.5:1 (an internal choice, not shown in Settings; see settings.themeContrast):
 *  - 'pale-text': Vizor's surfaces as they are; text colours that fall short are lightened (readable()).
 *  - 'dark-cards': the accent, status and muted text keep their exact colours; instead the page, card,
 *    raised, input and border colours are all darkened by the same amount (1% steps towards black) until
 *    those colours pass everywhere, badges included. Faint text is then made readable on the darker surfaces.
 * Light themes always use 'pale-text': darkening a light surface lowers the contrast of its dark text.
 */
export const THEME_CONTRASTS = ['pale-text', 'dark-cards'] as const
export type ThemeContrast = (typeof THEME_CONTRASTS)[number]

const SURFACE_ROLES = ['BG', 'PANEL', 'PANEL2', 'RAISE', 'BORDER'] as const

function darkenedUntilReadable(p: BasePalette, fixed: { color: string; alpha: number }[]): BasePalette {
  for (let step = 0; step <= 100; step++) {
    const q = { ...p }
    for (const r of SURFACE_ROLES) q[r] = mix(p[r], '#000000', step / 100)
    const surfaces = [q.PANEL, q.RAISE, q.PANEL2, q.BG]
    const ok = fixed.every(({ color, alpha }) => [...surfaces, over(color, alpha, q.PANEL), over(color, alpha, q.RAISE)].every((b) => contrast(color, b) >= 4.5))
    if (ok) return q
  }
  throw new Error('no surface darkening makes the theme readable')
}

/** The theme's palette after tinting, with every text colour made readable. What themeVars() maps and the swatch draws. */
export function vizorPalette(id: VizorId, mode: ThemeContrast = 'dark-cards'): BasePalette & {
  ACC: string
  ACC_HI: string
  ACC_TXT: string
  /** Accent as text (the accent itself where it is readable). */
  ACC_TEXT: string
  FAINT: string
  ACC_SOFT_ALPHA: number
  STATUS: Record<'ok' | 'warn' | 'danger', { color: string; alpha: number }>
} {
  const th = VIZOR[id]
  const base = th.dark ? DARK : LIGHT
  const tinted = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, mix(v, th.acc, th.tint)])) as unknown as BasePalette
  const accSoft = th.preserveSurfaces ? 0.06 : th.dark ? 0.16 : 0.1
  const st = th.dark ? STATUS.dark : STATUS.light
  const vizorSurfaces = { ...tinted, ...th.over }
  const p =
    mode === 'dark-cards' && th.dark && !th.preserveSurfaces
      ? darkenedUntilReadable(vizorSurfaces, [
          { color: th.acc, alpha: accSoft },
          { color: vizorSurfaces.MUTED, alpha: 0 },
          ...(['ok', 'warn', 'danger'] as const).map((k) => ({ color: st[k][0], alpha: st[k][1] }))
        ])
      : vizorSurfaces
  const surfaces = [p.PANEL, p.RAISE, p.PANEL2, p.BG]
  const plain = (): string[] => surfaces
  /** On the surfaces and on its own tint over a panel or a raised surface (badges, notices). */
  const tintedBy = (alpha: number) => (c: string): string[] => [...surfaces, over(c, alpha, p.PANEL), over(c, alpha, p.RAISE)]
  const status = Object.fromEntries(
    (['ok', 'warn', 'danger'] as const).map((k) => {
      const [color, baseAlpha] = st[k]
      const alpha = th.preserveSurfaces ? 0.06 : baseAlpha
      return [k, { color: readable(color, tintedBy(alpha), th.dark), alpha }]
    })
  ) as Record<'ok' | 'warn' | 'danger', { color: string; alpha: number }>
  return {
    ...p,
    MUTED: readable(p.MUTED, plain, th.dark),
    FAINT: readable(p.DIM, plain, th.dark),
    ACC: th.acc,
    // the hover shade carries the same text as the accent (Vizor's light hovers are lighter, so white on them drops below 4.5:1)
    ACC_HI: readable(th.accHi, () => [th.accTxt], th.dark),
    ACC_TXT: th.accTxt,
    ACC_TEXT: readable(th.acc, tintedBy(accSoft), th.dark),
    ACC_SOFT_ALPHA: accSoft,
    STATUS: status
  }
}

/** Every variable a Vizor theme sets, so switching back to 'dark' or 'light' can remove them all. */
export const THEME_VAR_NAMES = [
  '--bg',
  '--bg-glow-1',
  '--bg-glow-2',
  '--panel',
  '--panel-solid',
  '--panel-raised',
  '--panel-border',
  '--panel-border-strong',
  '--input',
  '--text',
  '--text-muted',
  '--text-faint',
  '--accent',
  '--accent-strong',
  '--accent-hover',
  '--accent-contrast',
  '--accent-soft',
  '--gradient',
  '--focus',
  '--ok',
  '--ok-soft',
  '--warn',
  '--warn-soft',
  '--danger',
  '--danger-soft'
] as const

/** CSS variables a theme sets on <html>. Empty for 'dark' and 'light' (styles.css has their values). */
export function themeVars(id: ThemeId, mode: ThemeContrast = 'dark-cards'): Partial<Record<(typeof THEME_VAR_NAMES)[number], string>> {
  if (id === 'dark' || id === 'light') return {}
  const dark = VIZOR[id].dark
  const p = vizorPalette(id, mode)
  return {
    '--bg': p.BG,
    '--bg-glow-1': rgba(p.ACC, dark ? 0.1 : 0.08),
    '--bg-glow-2': 'transparent',
    '--panel': p.PANEL,
    '--panel-solid': p.PANEL,
    '--panel-raised': p.RAISE,
    '--panel-border': p.BORDER,
    '--panel-border-strong': mix(p.BORDER, p.TRACK, 0.35),
    '--input': p.PANEL2,
    '--text': p.FG,
    '--text-muted': p.MUTED,
    '--text-faint': p.FAINT,
    '--accent': p.ACC_TEXT,
    '--accent-strong': p.ACC,
    '--accent-hover': p.ACC_HI,
    '--accent-contrast': p.ACC_TXT,
    '--accent-soft': rgba(p.ACC, p.ACC_SOFT_ALPHA),
    '--gradient': `linear-gradient(135deg, ${p.ACC} 0%, ${p.ACC_HI} 100%)`,
    '--focus': dark ? p.ACC_HI : p.ACC,
    '--ok': p.STATUS.ok.color,
    '--ok-soft': rgba(p.STATUS.ok.color, p.STATUS.ok.alpha),
    '--warn': p.STATUS.warn.color,
    '--warn-soft': rgba(p.STATUS.warn.color, p.STATUS.warn.alpha),
    '--danger': p.STATUS.danger.color,
    '--danger-soft': rgba(p.STATUS.danger.color, p.STATUS.danger.alpha)
  }
}

/** The window background shown before the page paints (BrowserWindow backgroundColor). */
export function themeWindowBackground(id: ThemeId, mode: ThemeContrast = 'dark-cards'): string {
  if (id === 'dark') return '#0a0c12'
  if (id === 'light') return '#eef1f7'
  return vizorPalette(id, mode).BG
}

/** Colours of the small preview on a theme card in Settings. 'dark' and 'light' use styles.css's values. */
export function themeSwatch(id: ThemeId, mode: ThemeContrast = 'dark-cards'): { bg: string; side: string; panel: string; border: string; title: string; dim: string; accent: string } {
  if (id === 'dark') return { bg: '#0a0c12', side: '#161a25', panel: '#131721', border: '#282c36', title: '#eef0f6', dim: '#8b93a8', accent: '#7c6cff' }
  if (id === 'light') return { bg: '#eef1f7', side: '#e3e7f0', panel: '#fbfcfd', border: '#dcdee5', title: '#141826', dim: '#5a627a', accent: '#4c3bd6' }
  const p = vizorPalette(id, mode)
  return { bg: p.BG, side: p.PANEL2, panel: p.PANEL, border: p.BORDER, title: p.FG, dim: p.FAINT, accent: p.ACC }
}

// ------------------------------------------------------------------ fonts, size, style

/** Font families that ship with Windows 11 (Vizor's list; every one is in C:\Windows\Fonts on a clean install). */
export const UI_FONTS = {
  'segoe-var': null, // styles.css's own stack (Segoe UI Variable)
  segoe: 'Segoe UI',
  bahnschrift: 'Bahnschrift',
  calibri: 'Calibri',
  trebuchet: 'Trebuchet MS',
  verdana: 'Verdana',
  tahoma: 'Tahoma',
  candara: 'Candara',
  corbel: 'Corbel',
  cascadia: 'Cascadia Code'
} as const satisfies Record<string, string | null>
export const UI_FONT_IDS = Object.keys(UI_FONTS) as [keyof typeof UI_FONTS, ...(keyof typeof UI_FONTS)[]]
export type UiFontId = keyof typeof UI_FONTS

/** Interface size: the whole window is zoomed (Vizor's -2 / 0 / +2 / +4 px on its 15 px text). */
export const UI_SIZES = { small: 0.9, normal: 1, large: 1.1, xlarge: 1.2 } as const
export const UI_SIZE_IDS = Object.keys(UI_SIZES) as [keyof typeof UI_SIZES, ...(keyof typeof UI_SIZES)[]]
export type UiSizeId = keyof typeof UI_SIZES

/** 'soft': rounded corners (the app's look so far). 'hud': Vizor's own look, cut corners and narrow capital headings. */
export const UI_STYLES = ['soft', 'hud'] as const
export type UiStyleId = (typeof UI_STYLES)[number]

// ------------------------------------------------------------------ design system edges (docs/DESIGN.md)

/** Solid page / card / border / text colours of every theme, for the edge colours below. */
function solidSurfaces(id: ThemeId, mode: ThemeContrast): { BG: string; PANEL: string; BORDER: string; FG: string } {
  if (id === 'dark') return { BG: '#0a0c12', PANEL: '#161a25', BORDER: '#2a2e38', FG: '#eef0f6' }
  if (id === 'light') return { BG: '#eef1f7', PANEL: '#ffffff', BORDER: '#dcdee5', FG: '#141826' }
  const p = vizorPalette(id, mode)
  return { BG: p.BG, PANEL: p.PANEL, BORDER: p.BORDER, FG: p.FG }
}

/** The first shade from `from` towards `to` (2% steps) with at least `ratio` against every colour of `backs`. */
function edgeShade(from: string, to: string, backs: readonly string[], ratio: number): string {
  for (let step = 0; step <= 50; step++) {
    const c = mix(from, to, step / 50)
    if (backs.every((b) => contrast(c, b) >= ratio)) return c
  }
  throw new Error(`no edge shade between ${from} and ${to} reaches ${ratio}:1`)
}

/** Contrast of the two edge colours: interactive controls need 3:1 (WCAG 1.4.11); a card's outline a visible step. */
export const EDGE_CONTROL_RATIO = 3
export const EDGE_CARD_RATIO = 1.5

/**
 * The row-icon tints (docs/vizor-plan-c.md): one colour per navigation group, plus Settings. Each theme gets a
 * shade of these hues with at least TINT_RATIO against the card and against the icon's own badge, so a
 * tinted icon stays visible on light and dark themes alike.
 */
export const TINT_GROUPS = ['play', 'performance', 'display', 'sound', 'health', 'settings'] as const
export type TintGroup = (typeof TINT_GROUPS)[number]
const TINT_HUES: Record<TintGroup, string> = { play: '#e1caa2', performance: '#e9b872', display: '#b9a2e6', sound: '#9be3a8', health: '#ff9a8a', settings: '#d2c8b7' }
/** How much of the tint the badge behind the icon carries, over the card. */
export const TINT_BADGE_MIX = 0.2
export const TINT_RATIO = 3

/** Every design-system variable applyAppearance sets for every theme (the 'dark' and 'light' themes too). */
export const DESIGN_VAR_NAMES = ['--edge-card', '--edge-control', '--surface-card', ...TINT_GROUPS.flatMap((g) => [`--tint-${g}`, `--tint-${g}-bg`] as const)] as const

/** The first shade of `hue` (5% steps towards `to`) with TINT_RATIO against the card and its badge, and that badge. */
function tintPair(hue: string, panel: string, to: string): { fg: string; bg: string } {
  for (let step = 0; step <= 20; step++) {
    const fg = mix(hue, to, step / 20)
    const bg = mix(panel, fg, TINT_BADGE_MIX)
    if (contrast(fg, panel) >= TINT_RATIO && contrast(fg, bg) >= TINT_RATIO) return { fg, bg }
  }
  throw new Error(`no tint shade of ${hue} reaches ${TINT_RATIO}:1 on ${panel}`)
}

/**
 * The edges of the design system (src/renderer/src/components/ds.css):
 *  - --edge-control: the outline of an interactive control (switch, segmented control, input, a clickable
 *    tile), at least 3:1 against both the card and the page;
 *  - --edge-card: a card's outline, a visible step (1.5:1) against both, so cards stay apart from the page
 *    with the darker 'dark-cards' surfaces;
 *  - --surface-card: the card's solid colour (the app's own dark/light panels are translucent);
 *  - --tint-<group> / --tint-<group>-bg: a row icon's colour and its badge (TINT_GROUPS).
 */
export function designVars(id: ThemeId, mode: ThemeContrast = 'dark-cards'): Record<(typeof DESIGN_VAR_NAMES)[number], string> {
  const s = solidSurfaces(id, mode)
  const backs = [s.PANEL, s.BG]
  const tints: Record<string, string> = {}
  for (const g of TINT_GROUPS) {
    const { fg, bg } = tintPair(TINT_HUES[g], s.PANEL, isDarkTheme(id) ? '#ffffff' : '#000000')
    tints[`--tint-${g}`] = fg
    tints[`--tint-${g}-bg`] = bg
  }
  return {
    '--edge-card': edgeShade(s.BORDER, s.FG, backs, EDGE_CARD_RATIO),
    '--edge-control': edgeShade(s.BORDER, s.FG, backs, EDGE_CONTROL_RATIO),
    '--surface-card': s.PANEL,
    ...tints
  } as Record<(typeof DESIGN_VAR_NAMES)[number], string>
}
