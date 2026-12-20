/**
 * "Optimize my PC" on the Dashboard. Basic: one button, then the plan (each item with its own tick and a
 * plain reason), then what happened with one "Undo everything". Advanced: what each item changes, before
 * and after, and what was left alone. Debug: plan / run ids, journal ids and the raw result.
 *
 * The main process makes the plan and does every change through the features that own them
 * (src/main/optimize/); this card only shows and asks.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { EyeOff, History, Sparkles, Trash2, Undo2, Wrench } from 'lucide-react'
import { PRESETS } from '../../../shared/boost2'
import { APPLY_ORDER, runCounts, undoQueue, type OptimizeKind, type OptimizePlan, type OptimizePlanItem, type OptimizeRun, type OptimizeState, type RunItem } from '../../../shared/optimize'
import type { Translate } from '../../../shared/i18n'
import { errorMessage, invoke } from '../api'
import { useI18n } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { requestSearchTab } from '../search/tabs'
import { revealAnchor } from '../search/highlight'
import { requestDoctorHistory } from '../restore-nav'
import { SettingRow, StatusChip } from '../components/ds' // planc: the row
import { AsyncButton, Badge, Button, CheckRow, Notice } from '../components/ui'
import './optimize.css'
import { entryForStartup } from '../../../shared/never-touch' // nevertouch
import { NeverTouchLink, useNeverTouch } from './NeverTouchCard' // nevertouch

function itemTitle(t: Translate, kind: OptimizeKind, subject: string): string {
  if (kind === 'startup') return t('optimize.item.startup', { name: subject })
  if (kind === 'powerPlan') return t('optimize.item.powerPlan', { game: subject })
  return t('optimize.item.boostPreset', { game: subject })
}

function Raw({ value }: { value: unknown }): ReactNode {
  const { t } = useI18n()
  return (
    <details className="optimize-raw">
      <summary className="small">{t('optimize.debug.raw')}</summary>
      <pre className="mono small">{JSON.stringify(value, null, 2)}</pre>
    </details>
  )
}

function BeforeAfter({ target, before, after }: { target: string; before: string; after: string }): ReactNode {
  const { t } = useI18n()
  return (
    <dl className="optimize-tech small">
      <dt>{t('optimize.adv.target')}</dt>
      <dd className="mono">{target}</dd>
      <dt>{t('optimize.adv.before')}</dt>
      <dd className="mono">{before}</dd>
      <dt>{t('optimize.adv.after')}</dt>
      <dd className="mono">{after}</dd>
    </dl>
  )
}

/** Opens Settings at the admin helper card. */
function HelperNotice(): ReactNode {
  const { t } = useI18n()
  const { go, run } = useApp()
  return (
    <Notice tone="warn" title={t('optimize.helperTitle')}>
      <p className="optimize-p">{t('optimize.helperText')}</p>
      <Button
        size="small"
        icon={Wrench}
        onClick={() =>
          void run(t('optimize.helperSetUp'), async () => {
            go('settings')
            await revealAnchor('settings.helper', t('ui.search.anchorMissing', { title: t('optimize.helperSetUp'), page: t('shell.nav.settings') }))
          })
        }
      >
        {t('optimize.helperSetUp')}
      </Button>
    </Notice>
  )
}

function CleanerSuggestion({ diskNote }: { diskNote: string | null }): ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  return (
    <div className="optimize-aside">
      <strong className="optimize-h">{t('optimize.cleanerTitle')}</strong>
      <p className="optimize-p small muted">{t('optimize.cleanerText')}</p>
      {diskNote && <p className="optimize-p small">{t('optimize.doctorSays', { detail: diskNote })}</p>}
      <div>
        <Button
          size="small"
          icon={Trash2}
          onClick={() => {
            requestSearchTab('tools', 'cleaner')
            go('tools')
          }}
        >
          {t('optimize.cleanerOpen')}
        </Button>
      </div>
    </div>
  )
}

function PlanItemRow({ item, checked, onChange, reasonFor, onNeverSuggest }: { item: OptimizePlanItem; checked: boolean; onChange: (v: boolean) => void; reasonFor: (i: OptimizePlanItem) => string; onNeverSuggest: (i: OptimizePlanItem) => void }): ReactNode {
  const { t } = useI18n()
  return (
    <li className="optimize-item">
      <CheckRow
        label={itemTitle(t, item.kind, item.subject)}
        checked={checked}
        onChange={onChange}
        desc={
          <>
            <span className="optimize-why">{reasonFor(item)}</span>
            {item.doctor && <span className="optimize-why">{t('optimize.doctorSays', { detail: item.doctor })}</span>}
            {item.note && item.kind !== 'startup' && <span className="optimize-why">{item.note}</span>}
            {item.needsHelper && (
              <span className="optimize-chip">
                <Badge tone="warn">{t('optimize.needsHelper')}</Badge>
              </span>
            )}
          </>
        }
      />
      {/* nevertouch: begin */}
      {item.startup && (
        <div className="nevertouch-action">
          <Button size="small" variant="ghost" icon={EyeOff} aria-label={t('nevertouch.neverSuggestAria', { name: item.subject })} onClick={() => onNeverSuggest(item)}>
            {t('nevertouch.neverSuggest')}
          </Button>
        </div>
      )}
      {/* nevertouch: end */}
      <Level min="advanced">
        <BeforeAfter target={item.target} before={item.before} after={item.after} />
      </Level>
    </li>
  )
}

function PlanView({ plan, lastRun, onCancel, onApplied, onReplanned }: { plan: OptimizePlan; lastRun: OptimizeRun | null; onCancel: () => void; onApplied: (s: OptimizeState) => void; onReplanned: (p: OptimizePlan) => void }): ReactNode {
  const { t, fmt } = useI18n()
  const { run, go } = useApp()
  const neverTouch = useNeverTouch() // nevertouch
  const [tickedAll, setTicked] = useState<Set<string>>(() => new Set(plan.items.filter((i) => i.recommended).map((i) => i.id)))
  // nevertouch: a new plan (after "Never suggest this") keeps the ticks of the items it still has
  const ticked = useMemo(() => new Set([...tickedAll].filter((id) => plan.items.some((i) => i.id === id))), [tickedAll, plan])
  const neverSuggest = async (item: OptimizePlanItem): Promise<void> => {
    if (!item.startup) return
    if (!(await neverTouch.add(entryForStartup(item.startup, new Date().toISOString())))) return
    const p = await run(t('optimize.making'), () => invoke('optimize:plan'))
    if (p) onReplanned(p)
  }
  const safeTweaks = useMemo(() => fmt.list((PRESETS.find((p) => p.id === 'safe')?.tweaks ?? []).map((id) => t(`tune.tweak.${id}.title`))), [fmt, t])
  const reasonFor = (i: OptimizePlanItem): string =>
    i.kind === 'startup' ? (i.note ?? '') : i.kind === 'powerPlan' ? t('optimize.why.powerPlan') : t('optimize.why.boostPreset', { tweaks: safeTweaks })
  const toggle = (id: string, on: boolean): void =>
    setTicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const groups = APPLY_ORDER.map((kind) => ({ kind, items: plan.items.filter((i) => i.kind === kind) })).filter((g) => g.items.length > 0)
  const helperNeeded = plan.items.some((i) => i.needsHelper && ticked.has(i.id))
  const previousOn = lastRun !== null && undoQueue(lastRun).length > 0

  const apply = async (): Promise<void> => {
    const s = await run(t('optimize.applying'), () => invoke('optimize:apply', { planId: plan.id, itemIds: [...ticked] }), t('optimize.applied'))
    if (s) onApplied(s)
  }

  return (
    <div className="optimize-plan stack">
      <div>
        <h3 className="optimize-title">{t('optimize.planTitle')}</h3>
        <p className="optimize-p small muted">{t('optimize.planSub')}</p>
      </div>
      {plan.safeMode && <Notice tone="info">{t('optimize.safe')}</Notice>}
      {plan.problems.length > 0 && (
        <Notice tone="warn" title={t('optimize.problemsTitle')}>
          <ul className="optimize-list">
            {plan.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}
      {previousOn && <Notice tone="info">{t('optimize.previousStays')}</Notice>}
      {plan.items.length === 0 && (
        <Notice tone="ok" title={t('optimize.nothing')}>
          {plan.gameCount === 0 && (
            <>
              <p className="optimize-p">{t('optimize.noGames')}</p>
              <Button size="small" onClick={() => go('games')}>
                {t('optimize.openGames')}
              </Button>
            </>
          )}
        </Notice>
      )}
      {groups.map((g) => (
        <section key={g.kind} className="optimize-group" aria-label={t(`optimize.group.${g.kind}`)}>
          <h4 className="optimize-h">{t(`optimize.group.${g.kind}`)}</h4>
          <ul className="optimize-items">
            {g.items.map((i) => (
              <PlanItemRow key={i.id} item={i} checked={ticked.has(i.id)} onChange={(v) => toggle(i.id, v)} reasonFor={reasonFor} onNeverSuggest={(x) => void neverSuggest(x)} />
            ))}
          </ul>
        </section>
      ))}
      {plan.gameCount === 0 && plan.items.length > 0 && <p className="optimize-p small muted">{t('optimize.noGames')}</p>}
      {helperNeeded && <HelperNotice />}
      {plan.items.length > 0 && <p className="optimize-p small">{t('optimize.noRestart')}</p>}
      <Level min="advanced">
        {plan.skipped.length > 0 && (
          <section className="optimize-group" aria-label={t('optimize.skippedTitle')}>
            <h4 className="optimize-h">{t('optimize.skippedTitle')}</h4>
            <ul className="optimize-list small">
              {plan.skipped.map((s) => (
                <li key={`${s.kind}:${s.subject}`}>
                  <strong>{itemTitle(t, s.kind, s.subject)}</strong>: {s.reason}
                  {s.match && (
                    <Level min="debug">
                      {' '}
                      <span className="mono">{s.match}</span>
                    </Level>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </Level>
      <div>
        <NeverTouchLink /> {/* nevertouch */}
      </div>
      <CleanerSuggestion diskNote={plan.diskNote} />
      <Level min="debug">
        <p className="optimize-p small mono">{t('optimize.debug.plan', { id: plan.id, when: plan.at })}</p>
        <Raw value={plan} />
      </Level>
      <div className="btn-row">
        <Button onClick={onCancel}>{t('optimize.cancel')}</Button>
        {plan.items.length > 0 && (
          <AsyncButton variant="primary" icon={Sparkles} disabled={ticked.size === 0} onRun={apply}>
            {t('optimize.apply', { count: ticked.size })}
          </AsyncButton>
        )}
      </div>
    </div>
  )
}

function statusTone(i: RunItem): 'ok' | 'danger' | 'off' | 'warn' | 'info' {
  if (i.undo) return i.undo.result === 'restored' || i.undo.result === 'already-back' ? 'info' : 'warn'
  return i.status === 'applied' ? 'ok' : i.status === 'failed' ? 'danger' : 'off'
}

function RunView({ runRec, helperConnected, onClose, onChanged }: { runRec: OptimizeRun; helperConnected: boolean; onClose: () => void; onChanged: (s: OptimizeState) => void }): ReactNode {
  const { t, fmt } = useI18n()
  const { run, go } = useApp()
  const c = runCounts(runRec)
  const queue = undoQueue(runRec)
  const when = (iso: string): string => `${fmt.date(new Date(iso))} ${fmt.time(new Date(iso))}`
  const helperItems = !helperConnected && runRec.items.some((i) => i.status === 'applied' && i.undo === null && i.kind !== 'startup')

  const undo = async (): Promise<void> => {
    const s = await run(t('optimize.undoing'), () => invoke('optimize:undo'), t('optimize.undone'))
    if (s) onChanged(s)
  }

  return (
    <div className="optimize-run stack" role="status">
      <div>
        <h3 className="optimize-title">{t('optimize.sumTitle')}</h3>
        <p className="optimize-p small muted">
          {t('optimize.sumWhen', { when: when(runRec.at) })} · {t('optimize.sumCounts', { applied: c.applied, failed: c.failed, skipped: c.skipped })}
        </p>
        {runRec.undoneAt && (
          <p className="optimize-p small">
            <strong>{t('optimize.undoneTitle', { when: when(runRec.undoneAt) })}</strong> · {t('optimize.undoCounts', { done: c.undone, left: c.undoProblems })}
          </p>
        )}
      </div>
      {runRec.safeMode && <Notice tone="info">{t('optimize.safeRun')}</Notice>}
      <ul className="optimize-items">
        {runRec.items.map((i) => (
          <li key={i.itemId} className="optimize-item optimize-result">
            <div className="optimize-result-head">
              <StatusChip tone={statusTone(i)}>{i.undo ? t(`optimize.undo.${i.undo.result}`) : t(`optimize.status.${i.status}`)}</StatusChip>
              <span>{itemTitle(t, i.kind, i.subject)}</span>
            </div>
            {i.error && <p className="optimize-p small muted">{i.error}</p>}
            {i.undo?.reason && <p className="optimize-p small muted">{i.undo.reason}</p>}
            <Level min="advanced">
              <BeforeAfter target={i.target} before={i.before} after={i.after} />
            </Level>
            <Level min="debug">
              <p className="optimize-p small mono">
                {t('optimize.debug.journal')}: {i.journalId ?? '-'}
              </p>
            </Level>
          </li>
        ))}
      </ul>
      {c.failed > 0 && <p className="optimize-p small">{t('optimize.failedLeft')}</p>}
      {c.undoProblems > 0 && <Notice tone="warn">{t('optimize.undoLeft')}</Notice>}
      {helperItems && <HelperNotice />}
      <Level min="debug">
        <p className="optimize-p small mono">{t('optimize.debug.run', { id: runRec.id })}</p>
        <Raw value={runRec} />
      </Level>
      <div className="btn-row">
        {queue.length > 0 && (
          <AsyncButton variant="primary" icon={Undo2} onRun={undo}>
            {t('optimize.undoAll')}
          </AsyncButton>
        )}
        <Button
          icon={History}
          onClick={() => {
            requestDoctorHistory()
            go('doctor')
          }}
        >
          {t('optimize.history')}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t('optimize.close')}
        </Button>
      </div>
    </div>
  )
}

/** planc step 2: "Optimize my PC" as a row on Home; the plan, the result and their notices open under it, full width. */
export function OptimizeRow(): ReactNode {
  const { t } = useI18n()
  const { run, status } = useApp()
  const [state, setState] = useState<OptimizeState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [plan, setPlan] = useState<OptimizePlan | null>(null)
  const [showRun, setShowRun] = useState(false)

  useEffect(() => {
    let alive = true
    invoke('optimize:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [])

  const makePlan = async (): Promise<void> => {
    const p = await run(t('optimize.making'), () => invoke('optimize:plan'))
    if (p) {
      setPlan(p)
      setShowRun(false)
    }
  }
  const lastRun = state?.lastRun ?? null
  const undoable = lastRun ? undoQueue(lastRun).length : 0

  const flow = (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {state?.loadError && (
        <Notice tone="danger" title={t('optimize.broken', { error: state.loadError })}>
          <AsyncButton size="small" onRun={async () => setState((await run(t('optimize.reset'), () => invoke('optimize:resetBroken'))) ?? state)}>
            {t('optimize.reset')}
          </AsyncButton>
        </Notice>
      )}
      {plan ? (
        <PlanView
          plan={plan}
          lastRun={lastRun}
          onCancel={() => setPlan(null)}
          onReplanned={setPlan}
          onApplied={(s) => {
            setState(s)
            setPlan(null)
            setShowRun(true)
          }}
        />
      ) : showRun && lastRun ? (
        <RunView runRec={lastRun} helperConnected={status.helper.state === 'connected'} onClose={() => setShowRun(false)} onChanged={setState} />
      ) : (
        <>
          <NeverTouchLink /> {/* nevertouch */}
          {lastRun && undoable > 0 && (
            <p className="optimize-p small">
              {t('optimize.lastLine', { count: undoable })}{' '}
              <Button size="small" variant="ghost" onClick={() => setShowRun(true)}>
                {t('optimize.show')}
              </Button>
            </p>
          )}
        </>
      )}
    </>
  )
  const idle = !plan && !(showRun && lastRun)
  return (
    <SettingRow searchId="optimize.card" icon={Sparkles} tint="performance" title={t('optimize.title')} help={t('optimize.intro')} extra={<div className="optimize-card stack">{flow}</div>}>
      {idle && (
        <AsyncButton variant="primary" icon={Sparkles} className="optimize-go" onRun={makePlan} disabled={state === null || state.busy}>
          {t('optimize.button')}
        </AsyncButton>
      )}
    </SettingRow>
  )
}
