/** Settings: theme, font, size and style of the main window (ported from Vizor's look options). */
import type { ReactNode } from 'react'
import { Brush, Check } from 'lucide-react'
import { THEME_IDS, themeSwatch, UI_FONT_IDS, UI_FONTS, UI_SIZE_IDS, UI_STYLES, type ThemeContrast, type ThemeId } from '../../../shared/themes'
import type { SettingsPatch } from '../../../shared/schemas'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { Card, Segmented } from '../components/ui'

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

export function LookCard(): ReactNode {
  const { data, run } = useApp()
  const t = useT()
  const s = data.settings
  const save = (label: string, patch: SettingsPatch): void => void run(label, () => invoke('settings:update', patch))
  const font = s.uiFont ?? 'segoe-var'

  return (
    <Card title={t('settings.look.title')} icon={Brush} className="span-all">
      <div className="stack">
        <div className="look-section">
          <div className="text">
            <span>{t('settings.look.theme')}</span>
            <span className="desc">{t('settings.look.themeDesc')}</span>
          </div>
          <div className="theme-grid" role="group" aria-label={t('settings.look.theme')}>
            {THEME_IDS.map((id) => {
              const name = t(`settings.look.theme.${id}`)
              const on = s.theme === id
              return (
                <button key={id} type="button" className="theme-card" aria-pressed={on} aria-label={name} onClick={() => save(t('settings.look.theme'), { theme: id })}>
                  <ThemePreview id={id} mode={s.themeContrast} />
                  <span className="theme-name">
                    {name}
                    {on && <Check size={15} aria-hidden="true" />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="look-section">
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

        <div className="switch-row">
          <div className="text">
            <span>{t('settings.look.size')}</span>
            <span className="desc">{t('settings.look.sizeDesc')}</span>
          </div>
          <Segmented
            label={t('settings.look.size')}
            value={s.uiSize ?? 'normal'}
            onChange={(uiSize) => save(t('settings.look.size'), { uiSize })}
            options={UI_SIZE_IDS.map((value) => ({ value, label: t(`settings.look.size.${value}`) }))}
          />
        </div>

        <div className="switch-row">
          <div className="text">
            <span>{t('settings.look.style')}</span>
            <span className="desc">{t('settings.look.styleDesc')}</span>
          </div>
          <Segmented
            label={t('settings.look.style')}
            value={s.uiStyle ?? 'soft'}
            onChange={(uiStyle) => save(t('settings.look.style'), { uiStyle })}
            options={UI_STYLES.map((value) => ({ value, label: t(`settings.look.style.${value}`) }))}
          />
        </div>
      </div>
    </Card>
  )
}
