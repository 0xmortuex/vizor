import { Level } from '../levels'
/**
 * Settings: theme, navigation layout, font, size and style of the main window (ported from Vizor's look
 * options). The theme and layout pickers are also used by the setup wizard.
 * Basic: theme, layout and size. Advanced adds the font and the style (Soft / HUD).
 */
import type { ReactNode } from 'react'
import { Brush, Check } from 'lucide-react'
import { isWinterTheme, THEME_IDS, themeSwatch, UI_FONT_IDS, UI_FONTS, UI_SIZE_IDS, UI_STYLES, type ThemeContrast, type ThemeId } from '../../../shared/themes'
import type { SettingsPatch } from '../../../shared/schemas'
import { effectiveNavLayout, NAV_LAYOUTS, type NavLayout } from '../../../shared/nav'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { Card, Segmented } from '../components/ui'
import { SettingRow } from '../components/ds'
import { SnowSetting } from './pivotlook/SnowSetting' // pivotlook

/** A small picture of the theme (Vizor's ThemeCard): sidebar with a selected item, a panel, a slider and a button. */
function ThemePreview({ id, mode }: { id: ThemeId; mode: ThemeContrast | undefined }): ReactNode {
  const c = themeSwatch(id, mode)
  return (
    <span className="theme-preview" style={{ background: c.bg }} aria-hidden="true">
      <span className="tp-side" style={{ background: c.side }}>
        <span className="tp-dot" style={{ background: c.accent }} />
        <span className="tp-line" style={{ background: c.dim, width: '80%' }} />
        <span className="tp-line" style={{ background: c.dim, width: '62%' }} />
        <span className="tp-line" style={{ background: c.dim, width: '45%' }} />
      </span>
      <span className="tp-panel" style={{ background: c.panel, borderColor: c.border }}>
        <span className="tp-title" style={{ background: c.title }} />
        <span className="tp-track" style={{ background: c.dim }}>
          <span style={{ background: c.accent }} />
        </span>
        <span className="tp-btns">
          <span style={{ background: c.accent }} />
          <span style={{ borderColor: c.border }} />
        </span>
      </span>
    </span>
  )
}

/** The theme cards. */
export function ThemePicker(): ReactNode {
  const { data, run } = useApp()
  const t = useT()
  const s = data.settings
  const card = (id: ThemeId): ReactNode => {
    const name = t(`settings.look.theme.${id}`)
    const on = s.theme === id
    return (
      <button key={id} type="button" className="theme-card" aria-pressed={on} aria-label={name} onClick={() => void run(t('settings.look.theme'), () => invoke('settings:update', { theme: id }))}>
        <ThemePreview id={id} mode={s.themeContrast} />
        <span className="theme-name">
          {name}
          {on && <Check size={15} aria-hidden="true" />}
        </span>
      </button>
    )
  }
  return (
    <>
      <div className="theme-grid" role="group" aria-label={t('settings.look.theme')}>
        {THEME_IDS.filter((id) => !isWinterTheme(id)).map(card)}
      </div>
      {/* pivotlook: begin (the winter themes in their own group; snow falls with them by default) */}
      <div className="text" data-search-id="pivotlook.winter">
        <span>{t('pivotlook.winter.title')}</span>
        <span className="desc">{t('pivotlook.winter.desc')}</span>
      </div>
      <div className="theme-grid" role="group" aria-label={t('pivotlook.winter.title')}>
        {THEME_IDS.filter(isWinterTheme).map(card)}
      </div>
      {/* pivotlook: end */}
    </>
  )
}

/** A small drawing of a navigation layout: a grouped sidebar, or a rail with a section panel. */
function LayoutPreview({ layout }: { layout: NavLayout }): ReactNode {
  return (
    <span className="layout-preview" data-layout={layout} aria-hidden="true">
      {layout === 'rail' ? (
        <>
          <span className="lp-rail">
            <span />
            <span className="on" />
            <span />
            <span />
          </span>
          <span className="lp-panel">
            <span className="lp-line on" />
            <span className="lp-line" />
            <span className="lp-line" />
          </span>
        </>
      ) : (
        <span className="lp-side">
          <span className="lp-head" />
          <span className="lp-line on" />
          <span className="lp-line" />
          <span className="lp-head" />
          <span className="lp-line" />
          <span className="lp-line" />
        </span>
      )}
      <span className="lp-main">
        <span className="lp-search" />
        <span className="lp-tiles">
          <span />
          <span />
          <span />
        </span>
      </span>
    </span>
  )
}

/** Grouped sidebar (B, the default) or icon rail + panel (A). Changes at once. */
export function LayoutPicker(): ReactNode {
  const { data, run } = useApp()
  const t = useT()
  const current = effectiveNavLayout(data.settings)
  return (
    <div className="layout-grid" role="group" aria-label={t('ui.nav.layout')}>
      {NAV_LAYOUTS.map((l) => (
        <button key={l} type="button" className="theme-card layout-card" aria-pressed={current === l} onClick={() => void run(t('ui.nav.layout'), () => invoke('settings:update', { navLayout: l }))}>
          <LayoutPreview layout={l} />
          <span className="theme-name">
            {t(`ui.nav.layout.${l}`)}
            {current === l && <Check size={15} aria-hidden="true" />}
          </span>
          <span className="layout-desc">{t(`ui.nav.layout.${l}Desc`)}</span>
        </button>
      ))}
    </div>
  )
}

export function LookCard(): ReactNode {
  const { data, run } = useApp()
  const t = useT()
  const s = data.settings
  const save = (label: string, patch: SettingsPatch): void => void run(label, () => invoke('settings:update', patch))
  const font = s.uiFont ?? 'segoe-var'

  return (
    <Card searchId="p.settings.lookcard.settings.look.title" title={t('settings.look.title')} icon={Brush} className="span-all">
      <div className="stack">
        <details className="look-section" data-search-id="settings.theme"><summary>{t('settings.look.theme')}</summary>
          <div className="text">
            <span>{t('settings.look.theme')}</span>
            <span className="desc">{t('settings.look.themeDesc')}</span>
          </div>
          <ThemePicker />
        </details>

        <SnowSetting /> {/* pivotlook */}

        <details className="look-section" data-search-id="settings.layout"><summary>{t('ui.nav.layout')}</summary>
          <div className="text">
            <span>{t('ui.nav.layout')}</span>
            <span className="desc">{t('ui.nav.layoutDesc')}</span>
          </div>
          <LayoutPicker />
        </details>

        <Level min="advanced">
          <div className="look-section" data-search-id="settings.font">
            <div className="text">
              <span>{t('settings.look.font')}</span>
              <span className="desc">{t('settings.look.fontDesc')}</span>
            </div>
            <div className="font-grid" role="group" aria-label={t('settings.look.font')}>
              {UI_FONT_IDS.map((id) => {
                const family = UI_FONTS[id]
                const name = family ?? 'Segoe UI Variable'
                return (
                  <button key={id} type="button" className="font-tile" aria-pressed={font === id} onClick={() => save(t('settings.look.font'), { uiFont: id })}>
                    <span className="font-sample" style={{ fontFamily: family === null ? undefined : `'${family}', 'Segoe UI', sans-serif` }} aria-hidden="true">
                      Aa
                    </span>
                    <span className="font-name">{name}</span>
                    <span className="font-note">{t(`settings.look.fontNote.${id}`)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </Level>

        <SettingRow title={t('settings.look.size')} desc={t('settings.look.sizeDesc')} searchId="settings.size">
          <Segmented
            label={t('settings.look.size')}
            value={s.uiSize ?? 'normal'}
            onChange={(uiSize) => save(t('settings.look.size'), { uiSize })}
            options={UI_SIZE_IDS.map((value) => ({ value, label: t(`settings.look.size.${value}`) }))}
          />
        </SettingRow>

        <SettingRow title={t('settings.look.style')} desc={t('settings.look.styleDesc')} searchId="settings.style" min="advanced">
          <Segmented
            label={t('settings.look.style')}
            value={s.uiStyle ?? 'soft'}
            onChange={(uiStyle) => save(t('settings.look.style'), { uiStyle })}
            options={UI_STYLES.map((value) => ({ value, label: t(`settings.look.style.${value}`) }))}
          />
        </SettingRow>
      </div>
    </Card>
  )
}
