/** cs2clips: the recap's list of CS2 kill clips saved during the session (kills, map, time, Show in folder). */
import { useEffect, useState, type ReactNode } from 'react'
import type { Cs2Clip } from '../../../../shared/cs2clips'
import { errorMessage, invoke, on } from '../../api'
import { AsyncButton, Notice } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import './cs2clips.css'

export function Cs2RecapClips({ startedAt, endedAt }: { startedAt: string; endedAt: string }): ReactNode {
  const { t, fmt } = useI18n()
  const { run } = useApp()
  const [clips, setClips] = useState<Cs2Clip[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const load = (): void => {
      invoke('cs2clips:between', startedAt, endedAt).then(
        (c) => alive && setClips(c),
        (e: unknown) => alive && setError(errorMessage(e))
      )
    }
    load()
    // A clip's file arrives a moment after it was saved.
    const off = on('cs2clips:state', load)
    return () => {
      alive = false
      off()
    }
  }, [startedAt, endedAt])
  if (error) return <Notice tone="danger">{error}</Notice>
  if (clips.length === 0) return null
  const time = (iso: string): string => fmt.date(new Date(iso), { hour: '2-digit', minute: '2-digit' })
  return (
    <section className="cs2-recap" aria-label={t('cs2clips.recap.title')}>
      <p className="small cs2-p">
        <strong>{t('cs2clips.recap.list', { count: clips.length })}</strong>
      </p>
      <ul className="cs2-clips" role="list">
        {clips.map((c) => (
          <li key={c.id} className="cs2-clip">
            <strong>{t('cs2clips.recent.kills', { count: c.kills })}</strong>
            <span className="muted">{[c.map, time(c.at)].filter((x) => x !== null).join(' · ')}</span>
            {c.path !== null ? (
              <AsyncButton size="small" variant="ghost" aria-label={t('cs2clips.showAria', { when: time(c.at) })} onRun={() => run(t('cs2clips.showRun'), () => invoke('cs2clips:show', c.id))}>
                {t('cs2clips.show')}
              </AsyncButton>
            ) : (
              <span className="faint small">{t('cs2clips.recent.noFile')}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
