/**
 * Puts the look settings on the main window's <html>: the theme (data-theme = its dark/light base, so
 * [data-theme='light'] rules still apply, plus the theme's colour variables), the font, the size (CSS zoom)
 * and the style (data-ui-style, see appearance.css). Called whenever the settings change, so nothing needs
 * a restart.
 */
import type { Settings } from '../../shared/schemas'
import { designVars, isDarkTheme, THEME_VAR_NAMES, themeVars, UI_FONTS, UI_SIZES } from '../../shared/themes'
import type { Language } from '../../shared/i18n/types'
import './appearance.css'

export function applyAppearance(root: HTMLElement, s: Settings, lang: Language): void {
  root.dataset['theme'] = isDarkTheme(s.theme) ? 'dark' : 'light'
  const vars = themeVars(s.theme, s.themeContrast)
  for (const name of THEME_VAR_NAMES) {
    const v = vars[name]
    if (v === undefined) root.style.removeProperty(name)
    else root.style.setProperty(name, v)
  }
  // the design system's edges (docs/DESIGN.md), for every theme
  for (const [name, v] of Object.entries(designVars(s.theme, s.themeContrast))) root.style.setProperty(name, v)

  const family = UI_FONTS[s.uiFont ?? 'segoe-var']
  for (const name of ['--font', '--font-display']) {
    if (family === null) root.style.removeProperty(name)
    else root.style.setProperty(name, `'${family}', 'Segoe UI', sans-serif`)
  }

  root.style.setProperty('zoom', String(UI_SIZES[s.uiSize ?? 'normal']))
  root.dataset['uiStyle'] = s.uiStyle ?? 'soft'
  // The HUD style writes headings in capitals; the language makes Turkish i become İ.
  root.lang = lang
}
