/**
 * weekly: last week's recap (src/shared/weekly-recap.ts). On the Dashboard from Monday until "Got it";
 * in Sessions all week, with a Week / Month switch (month: this month so far). Nothing here measures anything.
 */
import { useState, type ReactNode } from 'react'
import { CalendarDays } from 'lucide-react'
import { durationText } from '../../../shared/sessions-logic'
import { lastWeekKey, type MonthlyRecap, type WeeklyRecap } from '../../../shared/weekly-recap' // month
import { invoke } from '../api'
import { Rows, SettingRow, StatusChip } from '../components/ds'
import { AsyncButton, Card, Segmented } from '../components/ui'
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
  const [period, setPeriod] = useState<'week' | 'month'>('week') // month: not kept; the card opens on Week
  const weekly = snapshot?.weekly ?? null
  const monthly = snapshot?.monthly ?? null
  if (dashboard ? weekly === null || snapshot?.weeklySeen : weekly === null && monthly === null) return null
  const month = !dashboard && period === 'month'
  const w = month ? monthly : weekly
  const date = (d: Date): string => fmt.date(d, { day: 'numeric', month: 'short' })
  // with nothing played in the chosen period the title still names it: last week, or this month
  const from = day(weekly?.week ?? lastWeekKey(Date.now()))
  const to = weekly ? day(weekly.weekEnd) : new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6)
  const title = month
    ? t('recap.month.title', { month: fmt.date(monthly ? day(monthly.month) : Date.now(), { month: 'long' }) })
    : t('recap.week.title', { from: date(from), to: date(to) })
  return (
    <Card
      searchId={dashboard ? 'recap.week' : undefined}
      title={title}
      icon={CalendarDays}
      actions={
        dashboard ? (
          <AsyncButton size="small" onRun={() => run(t('recap.week.gotItRun'), () => invoke('recap:weeklySeen'))}>
            {t('recap.week.gotIt')}
          </AsyncButton>
        ) : (
          <Segmented
            value={period}
            label={t('recap.period.label')}
            options={[
              { value: 'week', label: t('recap.period.week') },
              { value: 'month', label: t('recap.period.month') }
            ]}
            onChange={setPeriod}
          />
        )
      }
    >
      {w === null ? (
        <p className="muted" style={{ margin: 0 }}>{t(month ? 'recap.month.none' : 'recap.week.none')}</p>
      ) : (
        <WeekRows w={w} />
      )}
    </Card>
  )
}

/** The rows, for a week or a month (same numbers). */
function WeekRows({ w }: { w: WeeklyRecap | MonthlyRecap }): ReactNode {
  const { t, fmt } = useI18n()
  const fpsTone = w.fpsChange === null || w.fpsChange === 0 ? 'info' : w.fpsChange > 0 ? 'ok' : 'warn'
  return (
    <>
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
    </>
  )
}
