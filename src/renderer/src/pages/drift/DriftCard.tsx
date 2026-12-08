/**
 * drift: "Windows undid N Vizor tweaks" in Doctor (Basic). Lists the tweaks Windows (an update, another app)
 * changed back, with Re-apply all, Re-apply per tweak and "Stop tracking this one", the outcome of the last
 * re-apply per tweak, and the choice "When Windows undoes a tweak: Ask me / Re-apply automatically".
 * Advanced: Vizor's value and the value now, the tweaks still in place and the ones no longer tracked.
 * Debug: the ones that cannot be checked and why, the Windows build, the last check and the journal ids.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { EyeOff, RefreshCw, RotateCcw, ShieldCheck, Undo2 } from 'lucide-react'
import { DRIFT_MODES, driftHeadline, type DriftItem, type DriftSnapshot } from '../../../../shared/drift'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Card, Notice, Segmented, Spinner } from '../../components/ui'
import { SettingRow, StatusChip } from '../../components/ds'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { useI18n } from '../../i18n'
import './drift.css'

export function DriftCard(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const [s, setS] = useState<DriftSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setS(await invoke('drift:get'))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])
  useEffect(() => void load(), [load])

  const apply = (next: DriftSnapshot | undefined): void => {
    if (next) setS(next)
  }
  const day = (iso: string): string => fmt.date(new Date(iso), { day: 'numeric', month: 'short' })
  const when = (iso: string): string => fmt.date(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const reapply = async (ids: string[], label: string): Promise<void> => apply(await run(label, () => invoke('drift:reapply', ids)))
  const source = (i: DriftItem): string => t(`doctor.source.${i.source}`)

  return (
    <Card searchId="drift.card" title={t('drift.ui.title')} icon={ShieldCheck}>
      {error && <Notice tone="danger">{error}</Notice>}
      {!s && !error && <Spinner label={t('drift.ui.loading')} />}
      {s?.loadError && (
        <Notice tone="danger" title={t('drift.ui.loadError', { error: s.loadError })}>
          <div className="btn-row">
            <AsyncButton size="small" onRun={async () => apply(await run(t('drift.ui.resetRun'), () => invoke('drift:resetBroken')))}>
              {t('drift.ui.reset')}
            </AsyncButton>
          </div>
        </Notice>
      )}
      {s && (
        <div className="drift stack">
          {s.drifted.length > 0 ? (
            <div className="drift-undone">
              <Notice tone="warn" title={driftHeadline(s.drifted.length, s.cause, t, day)}>
                {t('drift.ui.explain')}
              </Notice>
              <ul className="drift-list" aria-label={t('drift.ui.undoneList')}>
                {s.drifted.map((i) => (
                  <li key={i.entryId} className="drift-row">
                    <div className="drift-text">
                      <strong>{i.what}</strong>
                      <span className="small muted">{t('drift.ui.madeBy', { source: source(i), day: day(i.appliedAt) })}</span>
                      <Level min="advanced">
                        <span className="small muted">{t('drift.ui.values', { expected: i.expected, now: i.now ?? t('drift.ui.unreadable') })}</span>
                      </Level>
                      <Level min="debug">
                        <span className="small faint">{t('drift.ui.debugLine', { id: i.entryId, target: i.target })}</span>
                      </Level>
                    </div>
                    <div className="btn-row">
                      <AsyncButton size="small" icon={RotateCcw} aria-label={t('drift.ui.reapplyOneAria', { what: i.what })} onRun={() => reapply([i.entryId], t('drift.ui.reapplyRun'))}>
                        {t('drift.ui.reapplyOne')}
                      </AsyncButton>
                      <AsyncButton
                        size="small"
                        variant="ghost"
                        icon={EyeOff}
                        aria-label={t('drift.ui.ignoreAria', { what: i.what })}
                        onRun={async () => apply(await run(t('drift.ui.ignoreRun'), () => invoke('drift:ignore', i.entryId), t('drift.ui.ignored')))}
                      >
                        {t('drift.ui.ignore')}
                      </AsyncButton>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="btn-row">
                <AsyncButton variant="primary" icon={RotateCcw} onRun={() => reapply(s.drifted.map((i) => i.entryId), t('drift.ui.reapplyRun'))}>
                  {t('drift.ui.reapplyAll', { count: s.drifted.length })}
                </AsyncButton>
              </div>
            </div>
          ) : (
            <p className="small" style={{ margin: 0 }}>
              {s.lastCheck === null ? t('drift.ui.notYet') : s.ok.length > 0 ? t('drift.ui.allFine', { count: s.ok.length }) : t('drift.ui.nothing')}
            </p>
          )}

          {s.lastReapply && (
            <Notice tone={s.lastReapply.failed > 0 ? 'danger' : 'ok'} title={s.lastReapply.failed > 0 ? t('drift.ui.resultSome', { done: s.lastReapply.reapplied, failed: s.lastReapply.failed }) : t('drift.ui.resultAll', { count: s.lastReapply.reapplied })}>
              <ul className="drift-outcomes">
                {s.lastReapply.outcomes.map((o) => (
                  <li key={o.entryId}>
                    <StatusChip tone={o.result === 'failed' ? 'danger' : 'ok'}>{t(`drift.outcome.${o.result}`)}</StatusChip> {o.what}
                    {o.error && <span className="drift-error">: {o.error}</span>}
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          <SettingRow searchId="drift.mode" title={t('drift.ui.modeTitle')} desc={s.mode === 'auto' ? t('drift.ui.modeAutoDesc') : t('drift.ui.modeAskDesc')}>
            <Segmented
              label={t('drift.ui.modeTitle')}
              value={s.mode}
              options={DRIFT_MODES.map((m) => ({ value: m, label: t(`drift.mode.${m}`) }))}
              onChange={(mode) => void run(t('drift.ui.modeRun'), () => invoke('drift:setMode', mode)).then(apply)}
            />
          </SettingRow>

          <div className="row drift-foot">
            <span className="small muted">{s.lastCheck ? t('drift.ui.checkedAt', { at: when(s.lastCheck.at) }) : t('drift.ui.schedule')}</span>
            <AsyncButton size="small" icon={RefreshCw} disabled={s.checking} onRun={async () => apply(await run(t('drift.ui.checkRun'), () => invoke('drift:check')))}>
              {t('drift.ui.checkNow')}
            </AsyncButton>
          </div>
          {s.safeMode && <p className="small muted" style={{ margin: 0 }}>{t('drift.ui.safeMode')}</p>}

          <Level min="advanced">
            {s.ok.length > 0 && (
              <details className="drift-more">
                <summary>{t('drift.ui.okTitle', { count: s.ok.length })}</summary>
                <ul className="drift-plain">
                  {s.ok.map((i) => (
                    <li key={i.entryId}>
                      {i.what} <span className="small muted">({source(i)}: {i.expected})</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {s.ignored.length > 0 && (
              <details className="drift-more">
                <summary>{t('drift.ui.ignoredTitle', { count: s.ignored.length })}</summary>
                <ul className="drift-plain">
                  {s.ignored.map((i) => (
                    <li key={i.entryId} className="drift-row">
                      <span>{i.what}</span>
                      <AsyncButton
                        size="small"
                        variant="ghost"
                        icon={Undo2}
                        aria-label={t('drift.ui.trackAgainAria', { what: i.what })}
                        onRun={async () => apply(await run(t('drift.ui.trackAgainRun'), () => invoke('drift:unignore', i.entryId)))}
                      >
                        {t('drift.ui.trackAgain')}
                      </AsyncButton>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Level>

          <Level min="debug">
            <div className="drift-debug small">
              <strong>{t('drift.ui.cantTitle', { count: s.cant.length })}</strong>
              {s.cant.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>{t('drift.ui.cantNone')}</p>
              ) : (
                <ul className="drift-plain">
                  {s.cant.map((i) => (
                    <li key={i.entryId}>
                      {i.what} <span className="muted">({source(i)})</span>: {t(`drift.cant.${i.cant ?? 'unreadable'}`)}
                      {i.detail && <span className="faint"> {i.detail}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="faint" style={{ margin: 0 }}>
                {t('drift.ui.debugOs', { build: s.build ?? '-', boot: s.bootAt ? when(s.bootAt) : '-' })}
                {' · '}
                {s.update ? t('drift.ui.debugUpdate', { previous: s.update.previous, build: s.update.build, at: when(s.update.at) }) : t('drift.ui.debugNoUpdate')}
                {s.lastCheck && (
                  <>
                    {' · '}
                    {t('drift.ui.debugCheck', { trigger: s.lastCheck.trigger, at: when(s.lastCheck.at) })}
                    {s.lastCheck.error && ` · ${s.lastCheck.error}`}
                  </>
                )}
              </p>
            </div>
          </Level>
        </div>
      )}
    </Card>
  )
}
