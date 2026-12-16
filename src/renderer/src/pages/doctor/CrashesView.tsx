/**
 * crash: Doctor › Crashes. The game crashes of the last 30 days (kept on the sessions in sessions.json), grouped
 * by what failed, so a cause that repeats stands out. Read only: nothing here changes anything.
 */
import type { ReactNode } from 'react'
import { Bug } from 'lucide-react'
import { causeText, groupCrashes } from '../../../../shared/crash'
import { shownDriverVersion } from '../../../../shared/driver'
import { useSessions } from '../../hooks'
import { useNow } from '../../state'
import { useI18n } from '../../i18n'
import { Card, Notice, Spinner } from '../../components/ui'
import { Rows, SettingRow, StatusChip } from '../../components/ds'

export function CrashesView(): ReactNode {
  const { t } = useI18n()
  const now = useNow(60_000)
  const { snapshot, error } = useSessions()
  if (error) return <Notice tone="danger" title={t('sessions.loadError')}>{error}</Notice>
  if (!snapshot) return <Spinner label={t('common.loading')} />
  const groups = groupCrashes(snapshot.sessions, now)
  return (
    <Card title={t('sessions.crash.view.title')} icon={Bug} searchId="crash.view">
      <p className="small muted">{t('sessions.crash.view.intro')}</p>
      {groups.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>{t('sessions.crash.view.none')}</p>
      ) : (
        <Rows>
          {groups.map((g) => (
            <SettingRow
              key={g.key}
              title={`${causeText(t, g.cause)} · ${t('sessions.crash.view.count', { count: g.count })}`}
              desc={[
                g.games.map((x) => (x.count > 1 ? t('sessions.crash.view.gameTimes', { game: x.name, count: x.count }) : x.name)).join(', '),
                g.modules.join(', '),
                ...(g.allSinceDriver ? [t('sessions.crash.view.since', { version: shownDriverVersion(g.allSinceDriver) })] : [])
              ].join(' · ')}
              tone={g.count > 1 ? 'warn' : undefined}
            >
              <StatusChip tone={g.count > 1 ? 'warn' : 'info'}>{g.count > 1 ? t('sessions.crash.view.repeats') : t('sessions.crash.view.once')}</StatusChip>
            </SettingRow>
          ))}
        </Rows>
      )}
    </Card>
  )
}
