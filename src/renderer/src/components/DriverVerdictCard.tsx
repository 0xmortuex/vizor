// driververdict: begin (Driver B: every game played on both drivers, before vs after; shown once there was an update)
import { useMemo, type ReactNode } from 'react'
import { driverVerdict, verdictChip, type GameVerdict } from '../../../shared/driver-verdict'
import type { SessionRecord } from '../../../shared/sessions'
import { shownDriverVersion } from '../../../shared/driver'
import { useT } from '../i18n'
import { Badge, Card } from './ui'

const TONE: Record<GameVerdict['kind'], 'danger' | 'ok' | 'default'> = { worse: 'danger', better: 'ok', same: 'default', few: 'default' }

export function DriverVerdictCard({ sessions }: { sessions: SessionRecord[] }): ReactNode {
  const t = useT()
  const v = useMemo(() => driverVerdict(sessions), [sessions])
  if (v === null || v.games.length === 0) return null
  return (
    <Card title={t('driver.verdict.title')}>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('driver.verdict.intro')}
      </p>
      <p className="mono" style={{ margin: '0 0 8px' }}>
        <strong>{t('driver.verdict.pair', { from: shownDriverVersion(v.from), to: shownDriverVersion(v.to) })}</strong>
      </p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {v.games.map((g) => (
          <li key={g.gameId} className="row" style={{ justifyContent: 'space-between' }}>
            <span>
              {g.gameName} <span className="muted small">{t('driver.verdict.sessions', { before: g.before, after: g.after })}</span>
            </span>
            <Badge tone={TONE[g.verdict.kind]}>{verdictChip(t, g.verdict)}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  )
}
// driververdict: end
