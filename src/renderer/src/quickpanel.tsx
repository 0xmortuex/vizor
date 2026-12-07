/**
 * The quick panel window: a grid of tiles drawn over the game while the panel is open.
 * It only receives what to draw (window.quickPanel.onView) and sends the id of a clicked tile or "close"
 * (window.quickPanel.activate / close); the main process checks the id and runs the tile's call. The window
 * never takes the focus, so the arrow keys, Enter and Esc are global shortcuts in the main process, and the
 * tile they are on arrives in the view (`focus`), drawn here as the focused tile.
 * Colours and font come from the overlay look (src/shared/overlay-look.ts), readable over any game picture.
 */
import { StrictMode, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import './quickpanel.css'
import type { QpWindowApi, QpWindowPayload } from '../../shared/quickpanel'
import { pretty } from './format'
import { I18nProvider, useI18n } from './i18n'

declare global {
  interface Window {
    quickPanel: QpWindowApi
  }
}

function QuickPanelApp(): ReactNode {
  const { t, lang } = useI18n()
  const [payload, setPayload] = useState<QpWindowPayload | null>(null)
  useEffect(() => window.quickPanel.onView(setPayload), [])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  if (!payload) return null
  const v = payload.view
  const style = { ...payload.look.vars, '--qp-cols': String(v.columns) } as CSSProperties
  const footer = v.message
    ? v.message.text
    : v.preview
      ? t('quickpanel.win.previewHint')
      : v.hotkey
        ? t('quickpanel.win.keysHint', { key: pretty(v.hotkey) })
        : t('quickpanel.win.keysHintNoKey')
  return (
    <div className="qp-card" data-ov-style={payload.look.style} style={style} role="group" aria-label={t('quickpanel.win.title')}>
      <div className="qp-head">
        <span className="qp-title">{t('quickpanel.win.title')}</span>
        <button type="button" className="qp-close" aria-label={t('quickpanel.win.close')} title={t('quickpanel.win.close')} onClick={() => window.quickPanel.close()}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {v.tiles.length === 0 ? (
        <p className="qp-empty">{t('quickpanel.win.empty')}</p>
      ) : (
        <div className="qp-grid">
          {v.tiles.map((tile, i) => {
            const busy = v.busy.includes(tile.id)
            const focused = i === v.focus
            const cls = ['qp-tile', focused ? 'is-focus' : '', tile.on === true ? 'is-on' : '', !tile.available ? 'is-unavailable' : '', busy ? 'is-busy' : ''].filter(Boolean).join(' ')
            return (
              <button
                key={tile.id}
                type="button"
                className={cls}
                aria-current={focused || undefined}
                aria-pressed={tile.on === null ? undefined : tile.on}
                aria-disabled={!tile.available || undefined}
                aria-busy={busy || undefined}
                aria-label={`${tile.label}: ${tile.state}${tile.reason ? `. ${tile.reason}` : ''}`}
                onClick={() => window.quickPanel.activate(tile.id)}
              >
                <span className="qp-label">{tile.label}</span>
                <span className="qp-state">
                  {/* The pill marks "on" where the state names something else (a preset, a game). */}
                  {tile.on === true && tile.state !== t('quickpanel.state.on') && <span className="qp-pill">{t('quickpanel.state.on')}</span>}
                  <span className="qp-state-text">{busy ? t('quickpanel.win.working') : tile.state}</span>
                </span>
                {tile.reason && <span className="qp-reason">{tile.reason}</span>}
              </button>
            )
          })}
        </div>
      )}
      <div className={`qp-foot${v.message?.tone === 'error' ? ' is-problem' : ''}`} role="status" aria-live="polite">
        {footer}
      </div>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('#root missing')
createRoot(root).render(
  <StrictMode>
    <I18nProvider pushed>
      <QuickPanelApp />
    </I18nProvider>
  </StrictMode>
)
