/**
 * boostui: the round "push to start" button of the Game boost page, drawn like a car's ENGINE START / STOP
 * button: a metal bezel, a dark cap with the power glyph and small lettering, and a ring that lights up.
 * Only CSS and SVG (engine.css); the colours come from the theme variables, so it works in every theme.
 * It is a real <button> (Space and Enter work, aria-pressed tells whether the boost is on).
 */
import type { ReactNode } from 'react'
import { useT } from '../../i18n'
import type { EnginePhase } from './engine-logic'
import './engine.css'

/** The ring: a circle of length 100 (pathLength), so the dash offset is a percentage. */
const R = 92

export function EngineButton({ phase, onPress, disabled, describedBy }: { phase: EnginePhase; onPress: () => void; disabled?: boolean; describedBy?: string }): ReactNode {
  const t = useT()
  const on = phase === 'on' || phase === 'igniting'
  const busy = phase === 'starting' || phase === 'stopping'
  const label = busy ? (phase === 'starting' ? t('boostui.btn.starting') : t('boostui.btn.stopping')) : on ? t('boostui.btn.ariaOn') : t('boostui.btn.ariaOff')
  return (
    <button
      type="button"
      className="engine-btn"
      data-phase={phase}
      aria-pressed={on || phase === 'stopping'}
      aria-busy={busy}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onPress}
    >
      <svg className="engine-svg" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <circle className="engine-track" cx="100" cy="100" r={R} />
        <circle className="engine-ring" cx="100" cy="100" r={R} pathLength={100} />
        <circle className="engine-ticks" cx="100" cy="100" r={R - 7} pathLength={100} />
      </svg>
      <span className="engine-cap" aria-hidden="true">
        <svg className="engine-glyph" viewBox="0 0 24 24">
          <path d="M12 3v8" />
          <path d="M6.4 6.6a8 8 0 1 0 11.2 0" />
        </svg>
        <span className="engine-word">{t('boostui.btn.word')}</span>
        <span className="engine-sub">{t('boostui.btn.sub')}</span>
      </span>
    </button>
  )
}
