/**
 * weekly: last week's recap (src/shared/weekly-recap.ts). On the Dashboard from Monday until "Got it";
 * in Sessions all week. Nothing here measures anything.
 */
import type { ReactNode } from 'react'
import { CalendarDays } from 'lucide-react'
import { durationText } from '../../../shared/sessions-logic'
import { invoke } from '../api'
import { Rows, SettingRow, StatusChip } from '../components/ds'
import { AsyncButton, Card } from '../components/ui'
import { useI18n } from '../i18n'
import { useApp } from '../state'
import { useRecap } from './RecapCard'

/** 'YYYY-MM-DD' as a local date. */
const day = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d)
}

export function WeeklyRecapCard({ dashboard }: { dashboard: boolean }): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const { snapshot } = useRecap()
  const w = snapshot?.weekly ?? null
  if (w === null || (dashboard && snapshot?.weeklySeen)) return null
  const date = (key: string): string => fmt.date(day(key), { day: 'numeric', month: 'short' })
  const fpsTone = w.fpsChange === null || w.fpsChange === 0 ? 'info' : w.fpsChange > 0 ? 'ok' : 'warn'
  return (
    <Card
      searchId={dashboard ? 'recap.week' : undefined}
      title={t('recap.week.title', { from: date(w.week), to: date(w.weekEnd) })}
      icon={CalendarDays}
      actions={
        dashboard && (
          <AsyncButton size="small" onRun={() => run(t('recap.week.gotItRun'), () => invoke('recap:weeklySeen'))}>
            {t('recap.week.gotIt')}
          </AsyncButton>
        )
      }
    >
      <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{t('recap.week.played', { dur: durationText(t, w.playedMs) })}</p>
      <Rows>
        <SettingRow title={t('recap.tile.fps')}>
          <span>
            {w.avgFps === null ? t('recap.fps.none') : t('recap.fps.value', { n: fmt.number(Math.round(w.avgFps)) })}{' '}
            {w.fpsChange !== null && <StatusChip tone={fpsTone}>{`${w.fpsChange > 0 ? '+' : ''}${fmt.percent(w.fpsChange)}`}</StatusChip>}
          </span>
        </SettingRow>
        <SettingRow title={t('bound.recap.stutter.title')}>
          <span>
            {w.stutter === null ? t('recap.fps.none') : t('bound.recap.stutter.value', { score: fmt.number(w.stutter) })}{' '}
            {w.stutterChange !== null && <StatusChip tone={w.stutterChange === 'better' ? 'ok' : w.stutterChange === 'worse' ? 'warn' : 'info'}>{t(`recap.week.chip.${w.stutterChange}`)}</StatusChip>}
          </span>
        </SettingRow>
        <SettingRow title={t('recap.week.fixed')}>
          <span className="muted">{t('recap.week.fixedValue', { count: w.fixed })}</span>
        </SettingRow>
      </Rows>
    </Card>
  )
}
