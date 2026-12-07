/**
 * obs: the recap's OBS lines: "N clips — Open folder" when clips were saved during the game, and a line
 * when OBS skipped frames (encoder overloaded, or rendering lag) during the session.
 */
import type { ReactNode } from 'react'
import { obsLagLines, type RecapObs } from '../../../../shared/obs'
import { invoke } from '../../api'
import { StatusChip } from '../../components/ds'
import { AsyncButton } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import './obs.css'

export function ObsRecapLines({ obs, gameId, sessionId }: { obs: RecapObs | undefined; gameId: string; sessionId: string }): ReactNode {
  const { t, fmt } = useI18n()
  const { run } = useApp()
  if (!obs) return null
  const lag = obsLagLines(obs)
  if (obs.clipCount === 0 && lag.length === 0) return null
  return (
    <section className="obs-recap" aria-label={t('obs.recap.title')}>
      {obs.clipCount > 0 && (
        <div className="obs-recap-clips">
          <span>{t('obs.recap.clips', { count: obs.clipCount })}</span>
          <span aria-hidden="true">—</span>
          <AsyncButton size="small" variant="ghost" onRun={() => run(t('obs.recap.openFolderRun'), () => invoke('obs:showClips', gameId, sessionId))}>
            {t('obs.recap.openFolder')}
          </AsyncButton>
        </div>
      )}
      {lag.map((l) => (
        <p key={l.kind} className="small recap-p">
          <StatusChip tone="warn">OBS</StatusChip> {t(l.kind === 'encode' ? 'obs.recap.encode' : 'obs.recap.render', { percent: fmt.percent(l.percent, l.percent < 10 ? 1 : 0) })}
        </p>
      ))}
    </section>
  )
}
