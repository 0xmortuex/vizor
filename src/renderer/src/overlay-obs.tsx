/**
 * obs: the OBS rows of the in-game overlay card: a REC dot while OBS records (or "Replay" while only the
 * replay buffer runs), and the share of frames OBS skipped over the last few samples. The colours are the
 * card's own (--ov-* from src/shared/overlay-look.ts), so every theme keeps its contrast over any game.
 */
import type { ReactNode } from 'react'
import type { ObsOverlay } from '../../shared/obs'
import { useI18n } from './i18n'

export function ObsOverlayRows({ obs }: { obs: ObsOverlay }): ReactNode {
  const { t, fmt } = useI18n()
  const pct = (v: number | null): string => (v === null ? '-' : fmt.percent(v, 1))
  return (
    <>
      {(obs.recording || obs.replayBuffer) && (
        <div className="ov-row ov-obs" aria-label={obs.recording ? t('obs.overlay.recAria') : undefined}>
          <span className="ov-k">OBS</span>
          <span className="ov-v">
            {obs.recording && <span className="ov-rec-dot" aria-hidden="true" />}
            {obs.recording ? t('obs.overlay.rec') : t('obs.overlay.replay')}
          </span>
        </div>
      )}
      <div className="ov-row">
        <span className="ov-k">{t('obs.overlay.drop')}</span>
        <span className={obs.encodeDropPercent === null ? 'ov-v ov-why' : (obs.encodeDropPercent ?? 0) > 0 || (obs.renderDropPercent ?? 0) > 0 ? 'ov-v ov-bad-v' : 'ov-v'}>
          {obs.encodeDropPercent === null ? t('overlay.row.waiting') : t('obs.overlay.dropValue', { encode: pct(obs.encodeDropPercent), render: pct(obs.renderDropPercent) })}
        </span>
      </div>
    </>
  )
}
