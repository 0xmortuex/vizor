// pinghours: the "Ping by time of day" card at the top of the Network page (rules in src/shared/pinghours.ts)
import { useEffect, useState, type ReactNode } from 'react'
import { Clock } from 'lucide-react'
import { partOfDay, type PingHoursSnapshot } from '../../../../shared/pinghours'
import { errorMessage, invoke } from '../../api'
import { Card, Notice } from '../../components/ui'
import { useI18n } from '../../i18n'
import './netq.css'

const hh = (h: number): string => `${String(h % 24).padStart(2, '0')}:00`

export function PingHoursCard(): ReactNode {
  const { t, fmt } = useI18n()
  const [snap, setSnap] = useState<PingHoursSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('netq:pingHours').then(
      (s) => alive && setSnap(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [])
  const problem = error ?? (snap?.loadError ? t('network.hours.loadError', { error: snap.loadError }) : null)
  if (!snap && !problem) return null
  const enough = snap !== null && snap.days >= snap.minDays && snap.usualMs !== null
  const busy = snap?.busy ?? null
  const max = Math.max(1, ...(snap?.hours.filter((v): v is number => v !== null) ?? []))
  return (
    <Card title={t('network.hours.title')} icon={Clock}>
      {problem && <Notice tone="danger">{problem}</Notice>}
      {snap && !enough && (
        <div className="stack tight">
          <strong>{t('network.hours.notEnough')}</strong>
          <span className="small muted">{t('network.hours.notEnoughDetail', { days: snap.days, min: snap.minDays })}</span>
        </div>
      )}
      {snap && enough && (
        <div className="stack tight">
          <strong>{busy ? t(`network.hours.busy.${partOfDay(busy.from)}`, { from: hh(busy.from), to: hh(busy.to) }) : t('network.hours.steady')}</strong>
          <span className="small muted">{busy ? t('network.hours.busyDetail', { rise: fmt.number(busy.riseMs) }) : t('network.hours.steadyDetail', { usual: fmt.number(Math.round(snap.usualMs ?? 0)) })}</span>
          <ol className="ph-bars" aria-label={t('network.hours.aria')}>
            {snap.hours.map((ms, h) => {
              const label = ms === null ? t('network.hours.barNone', { hour: hh(h) }) : t('network.hours.bar', { hour: hh(h), ms: fmt.number(Math.round(ms)) })
              return (
                <li key={h} title={label}>
                  <span className="ph-bar" style={{ height: `${ms === null ? 0 : Math.max(4, Math.round((ms / max) * 100))}%` }} data-busy={busy && h >= busy.from && h < busy.to ? 'yes' : 'no'} />
                  <span className="sr-only">{label}</span>
                </li>
              )
            })}
          </ol>
          <div className="ph-axis small faint" aria-hidden="true">
            <span>{hh(0)}</span>
            <span>{hh(12)}</span>
            <span>{hh(23)}</span>
          </div>
        </div>
      )}
    </Card>
  )
}
