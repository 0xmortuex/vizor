/**
 * The soundboard overlay window: a grid of pads drawn over the game while the hold key is down.
 * It only receives what to draw (window.sbOverlay.onView) and sends the id of a clicked pad
 * (window.sbOverlay.pick); the main process checks the id and plays the sound. The window never takes
 * the focus, so the number keys are global shortcuts in the main process, not key events here.
 */
import { StrictMode, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './pages/Sounds/sounds.css'
import './sboverlay.css'
import { SBO_CELL, type SboWindowApi, type SboWindowPayload } from '../../shared/sboverlay'
import { applyAppearance } from './appearance'
import { pretty } from './format'
import { I18nProvider, useI18n } from './i18n'

declare global {
  interface Window {
    sbOverlay: SboWindowApi
  }
}

function SbOverlayApp(): ReactNode {
  const { t, lang } = useI18n()
  const [payload, setPayload] = useState<SboWindowPayload | null>(null)
  useEffect(() => window.sbOverlay.onView(setPayload), [])
  useEffect(() => {
    if (!payload) return
    const root = document.documentElement
    applyAppearance(root, payload.settings, lang)
    // The overlay has its own size setting; the app's text size would make the grid overflow its window.
    root.style.removeProperty('zoom')
  }, [payload, lang])
  if (!payload) return null
  const v = payload.view
  const cell = SBO_CELL[v.size]
  const style = { '--sbo-cell': `${cell}px`, gridTemplateColumns: `repeat(${v.columns}, ${cell}px)` } as CSSProperties
  return (
    <div className={`sbo-card sbo-${v.size}`} role="group" aria-label={t('sboverlay.win.title')}>
      <div className="sbo-head">
        <span className="sbo-title">{t('sboverlay.win.title')}</span>
        {/* A failed pick replaces the hint: the window is sized for the grid and this one line. */}
        <span className={`sbo-hint${v.picked?.error ? ' is-problem' : ''}`} role="status" aria-live="polite">
          {v.picked?.error ? t('sboverlay.win.problem', { error: v.picked.error }) : v.preview ? t('sboverlay.win.preview') : v.hotkey ? t('sboverlay.win.release', { key: pretty(v.hotkey) }) : ''}
        </span>
      </div>
      {v.pads.length === 0 ? (
        <p className="sbo-empty">{t('sboverlay.win.empty')}</p>
      ) : (
        <div className="sbo-grid" style={style}>
          {v.pads.map((p) => {
            const playing = v.playing.includes(p.soundId)
            const picked = v.picked?.soundId === p.soundId
            return (
              <button
                key={p.soundId}
                type="button"
                className={`sbo-pad snd-${p.color}${playing ? ' is-playing' : ''}${picked ? ' is-picked' : ''}${p.missing ? ' is-missing' : ''}`}
                aria-label={t('sboverlay.win.padLabel', { name: p.name, key: p.key })}
                aria-keyshortcuts={p.key}
                onClick={() => window.sbOverlay.pick(p.soundId)}
              >
                <span className="sbo-key" aria-hidden="true">
                  {p.key}
                </span>
                <span className="sbo-name">{p.name}</span>
                {p.missing && <span className="sbo-note">{t('sboverlay.win.missing')}</span>}
                {!p.missing && playing && <span className="sbo-note">{t('sboverlay.win.playing')}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('#root missing')
createRoot(root).render(
  <StrictMode>
    <I18nProvider pushed>
      <SbOverlayApp />
    </I18nProvider>
  </StrictMode>
)
