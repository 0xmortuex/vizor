/**
 * planc: the Doctor's History tab, above the restore points: every finished scan (newest first, the last 50),
 * each opening in place to its findings. Read only: old findings get no fix buttons (they may be out of date).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { ClipboardList } from 'lucide-react'
import type { CheckStatus, DoctorLast, DoctorReport } from '../../../../shared/doctor'
import { errorMessage, invoke, on } from '../../api'
import { useI18n } from '../../i18n'
import { Badge, Card, Notice } from '../../components/ui'

const TONE: Record<CheckStatus, 'ok' | 'warn' | 'danger'> = { pass: 'ok', warn: 'warn', fail: 'danger' }

function Findings({ at }: { at: string }): ReactNode {
  const { t } = useI18n()
  const [report, setReport] = useState<DoctorReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('doctor:report', at).then(
      (r) => {
        if (!alive) return
        if (r === null) setError(t('doctor.checkups.gone'))
        else setReport(r)
      },
      (e: unknown) => alive && setError(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [at, t])
  if (error) return <p className="small muted">{error}</p>
  if (!report) return null
  const found = report.checks.filter((c) => c.status !== 'pass')
  if (found.length === 0) return <p className="small muted">{t('doctor.checkups.nothing')}</p>
  return (
    <ul className="checkup-findings">
      {found.map((c) => (
        <li key={c.id}>
          <Badge tone={TONE[c.status]}>{t(`doctor.status.${c.status}`)}</Badge>
          <span className="checkup-text">
            <strong>{c.title}</strong>
            <span className="small muted">{c.detail}</span>
            {c.todo && <span className="small">{c.todo}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function CheckupHistory(): ReactNode {
  const { t, fmt } = useI18n()
  const [list, setList] = useState<DoctorLast[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  useEffect(() => {
    let alive = true
    const load = (): void => {
      invoke('doctor:history').then(
        (l) => {
          if (!alive) return
          setList(l)
          setError(null)
        },
        (e: unknown) => alive && setError(errorMessage(e))
      )
    }
    load()
    const off = on('doctor:last', load) // a new scan was saved
    return () => {
      alive = false
      off()
    }
  }, [])
  return (
    <Card title={t('doctor.checkups.title')} icon={ClipboardList}>
      {error && <Notice tone="danger">{error}</Notice>}
      {list && list.length === 0 && <p className="small muted">{t('doctor.checkups.empty')}</p>}
      {list && list.length > 0 && (
        <div className="checkup-list">
          {list.map((s) => (
            <details key={s.at} className="checkup" onToggle={(e) => {
                const isOpen = e.currentTarget.open // read now: React clears currentTarget after the handler
                setOpen((o) => ({ ...o, [s.at]: isOpen }))
              }}>
              <summary>
                <span className="checkup-when">{fmt.date(new Date(s.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                {s.counts.fail > 0 && <Badge tone="danger">{t('doctor.page.failed', { count: s.counts.fail })}</Badge>}
                {s.counts.warn > 0 && <Badge tone="warn">{t('doctor.page.toLook', { count: s.counts.warn })}</Badge>}
                <Badge tone="ok">{t('doctor.page.passed', { count: s.counts.pass })}</Badge>
              </summary>
              {open[s.at] && <Findings at={s.at} />}
            </details>
          ))}
        </div>
      )}
    </Card>
  )
}
