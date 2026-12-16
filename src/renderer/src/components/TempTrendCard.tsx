// temptrend: begin (Temp B: GPU and CPU temperature at high load, month by month; shown from the second month with data)
import { useEffect, useState, type ReactNode } from 'react'
import { showTempCard, TEMP_PARTS, tempRise, type TempMonth } from '../../../shared/temptrend'
import { invoke } from '../api'
import { errorMessage } from '../errors'
import { useI18n } from '../i18n'
import { Card, Notice } from './ui'
import './bottleneck.css'

export function TempTrendCard({ refreshKey }: { refreshKey: string }): ReactNode {
  const { t, fmt } = useI18n()
  const [months, setMonths] = useState<TempMonth[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    invoke('temptrend:get').then(
      (m) => {
        if (cancelled) return
        setMonths(m)
        setError(null)
      },
      (err: unknown) => {
        if (!cancelled) setError(errorMessage(err))
      }
    )
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  if (error !== null) {
    return (
      <Card title={t('insights.temp.title')}>
        <Notice tone="danger" title={t('insights.temp.loadError')}>
          {error}
        </Notice>
      </Card>
    )
  }
  if (months === null || !showTempCard(months)) return null
  const withYear = new Set(months.map((m) => m.month.slice(0, 4))).size > 1
  const label = (month: string): string =>
    fmt.date(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1), withYear ? { month: 'short', year: '2-digit' } : { month: 'short' })
  return (
    <Card title={t('insights.temp.title')}>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('insights.temp.intro')}
      </p>
      {TEMP_PARTS.map((part) => {
        const shown = months.filter((m) => m[part].samples > 0)
        if (shown.length === 0) return null
        const hot = tempRise(months, part)?.month ?? null
        const name = t(`insights.temp.part.${part}`)
        return (
          <section key={part} style={{ marginTop: 10 }}>
            <strong>{name}</strong>
            <ul className="bn-bars">
              {shown.map((m) => {
                const c = m[part].c
                return (
                  <li key={m.month} className="bn-bar-row">
                    <span className="bn-bar-label">{label(m.month)}</span>
                    {c === null ? (
                      <span className="bn-bar-none">{t('insights.temp.few')}</span>
                    ) : (
                      <>
                        <span className="bn-bar-track" role="meter" aria-label={t('insights.temp.barAria', { part: name, month: label(m.month), c })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={c}>
                          <span className={`bn-bar-fill ${m.month === hot ? 'hot' : ''}`} style={{ width: `${Math.min(100, c)}%` }} />
                        </span>
                        <span className="bn-bar-num mono">{t('insights.temp.c', { c })}</span>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </Card>
  )
}
// temptrend: end
