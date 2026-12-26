/**
 * "Before you uninstall Vizor" (Settings › Data & backup): the changes that are still on, one button that undoes
 * them, and what happened to each. The uninstaller's "Undo them first" opens Vizor here. The list and the undo run
 * are in src/shared/uninstall.ts.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ExternalLink, PackageX, Undo2 } from 'lucide-react'
import { leftovers, undoLeftovers, wentBack, type Leftover, type UndoFailures } from '../../../../shared/uninstall'
import { errorMessage, invoke } from '../../api'
import { More, Rows, SettingRow } from '../../components/ds'
import { AsyncButton, Badge, Card, Notice, Spinner } from '../../components/ui'
import { useT } from '../../i18n'
import { useApp } from '../../state'

export function UninstallCard(): ReactNode {
  const { run, status, info } = useApp()
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<Leftover[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Undone without an error; `wentBack` says which of them are really gone. */
  const [undone, setUndone] = useState<Leftover[]>([])
  const [failures, setFailures] = useState<UndoFailures>({})

  const load = useCallback(async () => {
    try {
      const [history, preview, footeq, hpeq, zapret, screen, cs2clips] = await Promise.all([
        invoke('restore:get'),
        invoke('restore:previewPutBack'),
        invoke('footeq:refresh'),
        invoke('hpeq:refresh'),
        invoke('zapret:overview'),
        invoke('screen:get'),
        invoke('cs2clips:get')
      ])
      // An unreadable journal looks empty: that must not read as "nothing is on".
      if (history.problem) throw new Error(t('doctor.history.brokenText', { problem: history.problem }))
      setRows(leftovers({ preview, footeq, hpeq, bypass: zapret.autostart, cs2clips, nvidiaAdded: screen.nvidiaAdded }, t))
      setError(null)
    } catch (err) {
      setRows(null)
      setError(errorMessage(err))
    }
  }, [t])

  // Every Settings group stays mounted, and reading the live values starts programs: read once this card is on screen.
  useEffect(() => {
    if (!box.current) return
    const seen = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return
      seen.disconnect()
      void load()
    })
    seen.observe(box.current)
    return () => seen.disconnect()
  }, [load])

  const on = rows?.filter((r) => r.undo !== null) ?? []
  const stays = rows?.filter((r) => r.undo === null) ?? []

  const back = wentBack(undone, rows)

  const undoAll = async (): Promise<void> => {
    const failed = await undoLeftovers(
      on,
      {
        journal: () => invoke('restore:putBack'),
        footeq: () => invoke('footeq:disconnect'),
        hpeq: () => invoke('hpeq:setEnabled', false),
        bypass: () => invoke('zapret:autostartSet', false, null),
        cs2clips: () => invoke('cs2clips:remove')
      },
      t
    )
    await load()
    setFailures(failed)
    setUndone((u) => [...u, ...on.filter((r) => failed[r.key] === undefined)])
  }

  const row = (r: Leftover, state: 'on' | 'back'): ReactNode => {
    const failure = state === 'on' ? (failures[r.key] ?? (undone.some((u) => u.key === r.key) ? t('uninstall.noEffect') : undefined)) : undefined
    const needsHelper = state === 'on' && r.helper && status.helper.state !== 'connected'
    return (
      <SettingRow
        key={`${state}:${r.key}`}
        title={r.what}
        desc={state === 'on' && r.backTo !== null ? t('uninstall.backTo', { before: r.backTo }) : undefined}
        more={needsHelper ? t('uninstall.helperHint') : undefined}
        tone={failure !== undefined ? 'danger' : undefined}
        extra={failure !== undefined ? <Notice tone="danger">{failure}</Notice> : undefined}
      >
        {r.restart && <Badge tone="warn">{t('uninstall.restart')}</Badge>}
        {needsHelper && <Badge tone="warn">{t('uninstall.helper')}</Badge>}
        {state === 'back' && <Badge tone="ok">{t('uninstall.back')}</Badge>}
        {failure !== undefined && <Badge tone="danger">{t('uninstall.failed')}</Badge>}
      </SettingRow>
    )
  }

  return (
    <Card title={t('uninstall.title')} icon={PackageX} searchId="settings.uninstall">
      <div className="stack" ref={box} aria-live="polite">
        {error !== null && (
          <Notice tone="danger" title={t('uninstall.readFailed')}>
            <div className="stack tight">
              <span>{error}</span>
              <div className="btn-row">
                <AsyncButton size="small" onRun={load}>{t('uninstall.retry')}</AsyncButton>
              </div>
            </div>
          </Notice>
        )}
        {rows === null && error === null && <Spinner label={t('uninstall.reading')} />}
        {on.length > 0 && <p className="muted" style={{ margin: 0 }}>{t('uninstall.stillOn', { count: on.length })}</p>}
        {back.length + on.length > 0 && (
          <Rows>
            {back.map((r) => row(r, 'back'))}
            {on.map((r) => row(r, 'on'))}
          </Rows>
        )}
        {on.length > 0 && (
          <div className="btn-row">
            <AsyncButton variant="primary" icon={Undo2} onRun={undoAll}>{t('uninstall.undoAll', { count: on.length })}</AsyncButton>
          </div>
        )}
        {rows !== null && on.length === 0 && (
          <Notice tone="ok" title={t('uninstall.ready')}>
            <div className="stack tight">
              <span>{t(stays.length > 0 ? 'uninstall.readyStays' : 'uninstall.readyText')}</span>
              <div className="btn-row">
                <AsyncButton size="small" icon={ExternalLink} disabled={info.safeMode} onRun={() => run(t('uninstall.openAppsRun'), () => invoke('library:openSettingsPage', 'ms-settings:appsfeatures'))}>
                  {t('uninstall.openApps')}
                </AsyncButton>
              </div>
            </div>
          </Notice>
        )}
        {stays.length > 0 && (
          <More label={t('uninstall.stays', { count: stays.length })}>
            <ul className="rh-plain">
              {stays.map((r) => (
                <li key={r.key}>
                  <strong>{r.what}</strong> <span className="small muted">{r.reason}</span>
                </li>
              ))}
            </ul>
          </More>
        )}
      </div>
    </Card>
  )
}
