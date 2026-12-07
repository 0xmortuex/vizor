import { Level, useLevel } from '../levels'
import { BigToggleCard } from '../components/ds'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Eye, Plus, Rocket, Search, Undo2, X } from 'lucide-react'
import type { BoostConfig, GameProfile } from '../../../shared/schemas'
import type { BoostPlan, ProcessGroup } from '../../../shared/types'
import { invoke, on } from '../api'
import { useApp } from '../state'
import { useT } from '../i18n'
import { AsyncButton, Badge, Button, Card, Modal, Notice, PageHead, Segmented, Spinner, SwitchRow } from '../components/ui'
import { boostSummaryLines, resolveBoostGameId } from './boost-logic'
// boost2: begin
import { AdvancedBoost, PlanList, useAdvancedModel } from './Boost2'
// boost2: end
// tune: begin
import { AutoTuneCard } from './AutoTune'
// tune: end
// guide: begin
import { BoostGuide, RecommendedSetup } from './BoostGuide'
// bottleneck: begin
import { BottleneckForGame } from '../components/BottleneckCard'
// bottleneck: end
import { GUIDE_TARGETS } from './guide-logic'
// guide: end
import { SetupChecksCard } from '../components/SetupChecksCard' // setup
import { SchedCard } from './schedab/SchedCard' // schedab
import { CpuLimitCard } from './cpulimit/CpuLimitCard' // cpulimit

function ProcessPicker({ title, exclude, onPick, onClose }: { title: string; exclude: string[]; onPick: (name: string) => void; onClose: () => void }): ReactNode {
  const { run } = useApp()
  const t = useT()
  const [groups, setGroups] = useState<ProcessGroup[] | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => {
    void run(t('boost.picker.listRun'), () => invoke('processes:list')).then((g) => setGroups(g ?? []))
  }, [run, t])
  const lower = new Set(exclude.map((e) => e.toLowerCase()))
  const shown = (groups ?? []).filter((g) => g.name.toLowerCase().endsWith('.exe') && !lower.has(g.name.toLowerCase()) && g.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <Modal title={title} onClose={onClose} footer={<Button onClick={onClose}>{t('boost.picker.done')}</Button>}>
      <p className="muted small">{t('boost.picker.intro')}</p>
      <div className="row" style={{ marginBottom: 10 }}>
        <Search size={16} aria-hidden="true" />
        <input className="input" style={{ flex: 1 }} placeholder={t('boost.picker.filter')} aria-label={t('boost.picker.filterAria')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups === null ? (
        <div className="row">
          <Spinner /> <span className="muted">{t('boost.picker.reading')}</span>
        </div>
      ) : (
        <div className="list" style={{ maxHeight: 340, overflow: 'auto' }}>
          {shown.map((g) => (
            <button key={g.name} type="button" className="list-item" onClick={() => onPick(g.name)}>
              <div className="grow">
                <div className="title">{g.name}</div>
                <div className="sub">
                  {t('boost.picker.count', { count: g.pids.length })}
                </div>
              </div>
              <Plus size={16} aria-hidden="true" />
            </button>
          ))}
          {shown.length === 0 && <div className="empty">{t('boost.picker.none')}</div>}
        </div>
      )}
    </Modal>
  )
}

function AppList({ label, names, onRemove, onAdd }: { label: string; names: string[]; onRemove: (n: string) => void; onAdd: () => void }): ReactNode {
  const t = useT()
  return (
    <div className="stack tight">
      <div className="row between">
        <span className="small muted" style={{ fontWeight: 600 }}>
          {label}
        </span>
        <Button size="small" icon={Plus} onClick={onAdd}>
          {t('boost.apps.add')}
        </Button>
      </div>
      {names.length === 0 ? (
        <span className="faint small">{t('boost.apps.empty')}</span>
      ) : (
        <div className="chips">
          {names.map((n) => (
            <span key={n} className="chip">
              {n}
              <button type="button" aria-label={t('boost.apps.remove', { name: n })} onClick={() => onRemove(n)}>
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function PlanView({ plan }: { plan: BoostPlan }): ReactNode {
  const t = useT()
  const empty = plan.close.length === 0 && plan.suspend.length === 0 && !plan.priority && !plan.powerPlan
  return (
    <div className="plan-section">
      {empty && <Notice tone="info">{t('boost.plan.empty')}</Notice>}
      {plan.close.length > 0 && (
        <>
          <h3>{t('boost.plan.close')}</h3>
          <ul>
            {plan.close.map((a) => (
              <li key={a.name}>
                {a.name} <span className="faint mono small">PID {a.pids.join(', ')}</span>
              </li>
            ))}
          </ul>
          {plan.relaunchClosed && <p className="faint small">{t('boost.plan.relaunch')}</p>}
        </>
      )}
      {plan.suspend.length > 0 && (
        <>
          <h3>{t('boost.plan.suspend')}</h3>
          <ul>
            {plan.suspend.map((a) => (
              <li key={a.name}>
                {a.name} <span className="faint mono small">PID {a.pids.join(', ')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {plan.priority && (
        <>
          <h3>{t('boost.plan.priority')}</h3>
          <ul>
            {plan.priority.targets ? (
              plan.priority.targets.map((p) => (
                <li key={p.pid}>
                  {p.startedBy ? t('boost.plan.priorityChild', { name: p.name, parent: p.startedBy }) : t('boost.plan.priorityTo', { name: p.name })} <span className="faint mono small">PID {p.pid}</span>
                </li>
              ))
            ) : (
              <li>
                {t('boost.plan.priorityTo', { name: plan.gameExe })} <span className="faint mono small">PID {plan.priority.pids.join(', ')}</span>
              </li>
            )}
          </ul>
        </>
      )}
      {plan.powerPlan && (
        <>
          <h3>{t('boost.plan.powerPlan')}</h3>
          <ul>
            <li>
              {t('boost.plan.powerSwitch', { from: plan.powerPlan.fromName, to: plan.powerPlan.toName })}
            </li>
          </ul>
        </>
      )}
      {plan.notRunning.length > 0 && (
        <>
          <h3>{t('boost.plan.notRunning')}</h3>
          <p className="small muted" style={{ margin: 0 }}>
            {plan.notRunning.join(', ')}
          </p>
        </>
      )}
      {plan.warnings.length > 0 && (
        <>
          <h3>{t('boost.plan.notes')}</h3>
          <ul>
            {plan.warnings.map((w) => (
              <li key={w} className="small">
                {w}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function BoostPage(): ReactNode {
  const { data, status, run, focusGameId } = useApp()
  const t = useT()
  const lv = useLevel()
  const [pickedId, setGameId] = useState<string>(focusGameId ?? status.boost.pendingGameId ?? data.games[0]?.id ?? '')
  // A picked or waiting game that no longer exists must not leave the page empty while other games are there.
  const gameId = resolveBoostGameId(pickedId, data.games)
  const game = data.games.find((g) => g.id === gameId) ?? null
  const [picker, setPicker] = useState<'close' | 'suspend' | null>(null)
  const [plan, setPlan] = useState<BoostPlan | null>(null)
  const [previewed, setPreviewed] = useState<Set<string>>(new Set())

  useEffect(() => setPlan(null), [gameId])
  // uxfix: a click on a "boost is ready" notification shows that game, also when this page is already open
  useEffect(() => on('navigate', (n) => { if (n.page === 'boost' && n.gameId) setGameId(n.gameId) }), [])
  // The advanced boost's state is read here so the checklist at the top and the Advanced card agree.
  const advanced = useAdvancedModel(gameId)

  const saveAsync = async (boost: BoostConfig): Promise<void> => {
    if (!game) return
    const next: GameProfile = { ...game, boost }
    await run(t('boost.page.saveRun'), () => invoke('games:save', next))
  }
  const save = (boost: BoostConfig): void => {
    void saveAsync(boost)
  }
  const preview = async (): Promise<void> => {
    const p = await run(t('boost.preview.run'), () => invoke('boost:preview', gameId))
    if (p) {
      setPlan(p)
      setPreviewed((s) => new Set(s).add(gameId))
    }
  }
  const pending = status.boost.pendingGameId === gameId
  const active = status.boost.active
  const options = useMemo(() => data.games.map((g) => ({ value: g.id, label: g.name })), [data.games])

  if (!game) {
    return (
      <div className="page">
        <PageHead title={t('boost.page.title')} />
        <div className="empty">{t('boost.page.empty')}</div>
      </div>
    )
  }
  const bc = game.boost
  return (
    <div className="page">
      <PageHead
        title={t('boost.page.title')}
        sub={t('boost.page.sub')}
        actions={
          options.length > 1 ? (
            <div id={GUIDE_TARGETS.game} tabIndex={-1}>
              <Segmented label={t('boost.page.game')} value={gameId} options={options} onChange={setGameId} />
            </div>
          ) : undefined
        }
      />

      {/* guide: begin */}
      <div style={{ marginBottom: 16 }}>
        <RecommendedSetup game={game} model={advanced} saveBoost={saveAsync} />
        <Level min="advanced"><BoostGuide game={game} gameCount={options.length} model={advanced} saveBoost={saveAsync} /></Level>
      </div>
      {/* guide: end */}

      {!lv.allows('advanced') && advanced.snap.value && advanced.snap.value.config.tweaks.length > 0 && (
        <Card title={t('tune.sec.tweaks')} searchId="boost.basicTweaks">
          <div className="stack">
            <ul className="small">
              {advanced.snap.value.config.tweaks.map((id) => <li key={id}>{t(`tune.tweak.${id}.title`)}</li>)}
            </ul>
            <div className="btn-row">
              <AsyncButton icon={Eye} onRun={advanced.preview}>{t('tune.ui.preview')}</AsyncButton>
              {advanced.plan && <AsyncButton variant="primary" disabled={!advanced.snap.value.gameRunning || advanced.plan.steps.length === 0 || advanced.snap.value.session?.active} onRun={advanced.apply}>{t('tune.ui.applyNow')}</AsyncButton>}
              {advanced.snap.value.session && <AsyncButton icon={Undo2} onRun={() => run(t('tune.ui.restoreRun'), async () => {
                await invoke('boost2:restore')
                await advanced.snap.reload()
              }, t('tune.ui.restoreDone'))}>{t('tune.ui.restoreNow')}</AsyncButton>}
            </div>
            {advanced.plan && <PlanList plan={advanced.plan} />}
          </div>
        </Card>
      )}

      <div className="stack" style={{ marginBottom: 16 }} data-search-id="boost.game">
        {pending && (
          <Notice tone="warn" title={t('boost.page.pendingTitle', { game: game.name })}>
            {t('boost.page.pendingText')}
          </Notice>
        )}
        {active && (
          <Notice tone="ok" title={t('boost.page.activeTitle', { game: active.gameName })}>
            {active.errors.length > 0 ? t('boost.page.activeFailed', { errors: active.errors.join('; ') }) : t('boost.page.activeOk')}
          </Notice>
        )}
        {status.boost.last && (status.boost.last.errors.length > 0 || status.boost.last.notes.length > 0) && !active && (
          <Notice tone={status.boost.last.errors.length > 0 ? 'danger' : 'info'} title={t('boost.page.lastRestore', { game: status.boost.last.gameName })}>
            {[...status.boost.last.errors, ...status.boost.last.notes].join(' ')}
          </Notice>
        )}
      </div>

      <div className="grid cols-2">
        <Card title={t('boost.settings.title', { game: game.name })} icon={Rocket}>
          <div className="stack">
            <BigToggleCard searchId="p.perf.boost.boost.settings.enable" title={t('boost.settings.enable')} desc={t('boost.settings.enableDesc', { exe: game.exe })} checked={bc.enabled} onChange={(v) => save({ ...bc, enabled: v, auto: v ? bc.auto : false })} />
            <SwitchRow searchId="p.perf.boost.boost.settings.auto"
              title={t('boost.settings.auto')}
              desc={previewed.has(gameId) || bc.auto ? t('boost.settings.autoDesc') : t('boost.settings.autoNeedsPreview')}
              checked={bc.auto}
              disabled={!bc.enabled || (!previewed.has(gameId) && !bc.auto)}
              onChange={(v) => save({ ...bc, auto: v })}
            />
            <ul className="small muted">{boostSummaryLines(bc, t).map((line) => <li key={line}>{line}</li>)}</ul>
            <Level min="advanced"><div className="divider" />
            <AppList label={t('boost.settings.closeApps')} names={bc.closeApps} onAdd={() => setPicker('close')} onRemove={(n) => save({ ...bc, closeApps: bc.closeApps.filter((x) => x !== n) })} />
            <SwitchRow searchId="p.perf.boost.boost.settings.relaunch" title={t('boost.settings.relaunch')} checked={bc.relaunchClosed} onChange={(v) => save({ ...bc, relaunchClosed: v })} />
            <AppList label={t('boost.settings.suspendApps')} names={bc.suspendApps} onAdd={() => setPicker('suspend')} onRemove={(n) => save({ ...bc, suspendApps: bc.suspendApps.filter((x) => x !== n) })} />
            <div className="divider" />
            <SwitchRow searchId="p.perf.boost.boost.settings.priority" title={t('boost.settings.priority')} desc={t('boost.settings.priorityDesc')} checked={bc.raisePriority} onChange={(v) => save({ ...bc, raisePriority: v })} />
            <div className="switch-row">
              <div className="text">
                <span>{t('boost.settings.powerPlan')}</span>
                <span className="desc">{t('boost.settings.powerPlanDesc')}</span>
              </div>
              <Segmented
                label={t('boost.settings.powerPlanLabel')}
                value={bc.powerPlan}
                onChange={(v) => save({ ...bc, powerPlan: v })}
                options={[
                  { value: 'none', label: t('boost.settings.power.none') },
                  { value: 'high', label: t('boost.settings.power.high') },
                  { value: 'ultimate', label: t('boost.settings.power.ultimate') }
                ]}
              />
            </div>
          </Level></div>
        </Card>

        <Card searchId="p.perf.boost.boost.preview.title"
          title={t('boost.preview.title')}
          icon={Eye}
          actions={
            <AsyncButton size="small" onRun={preview}>
              {plan ? t('boost.preview.refresh') : t('boost.preview.now')}
            </AsyncButton>
          }
        >
          {plan ? (
            <div className="stack">
              <PlanView plan={plan} />
              <div className="btn-row">
                {active ? (
                  <AsyncButton icon={Undo2} onRun={() => run(t('boost.preview.restoreRun'), () => invoke('boost:restore'), t('boost.preview.restoreDone'))}>
                    {t('boost.preview.restoreNow')}
                  </AsyncButton>
                ) : (
                  <AsyncButton
                    variant="primary"
                    icon={Rocket}
                    disabled={!bc.enabled}
                    onRun={async () => {
                      await run(t('boost.preview.applyRun'), () => invoke('boost:apply', gameId), t('boost.preview.applyDone'))
                      setPlan(null)
                    }}
                  >
                    {t('boost.preview.applyNow')}
                  </AsyncButton>
                )}
                {pending && (
                  <Button variant="ghost" onClick={() => void run(t('boost.preview.dismissRun'), () => invoke('boost:dismiss'))}>
                    {t('boost.preview.notThisTime')}
                  </Button>
                )}
              </div>
              <p className="faint small" style={{ margin: 0 }}>
                {t('boost.preview.recheck')}
              </p>
            </div>
          ) : (
            <div className="stack">
              <p className="muted" style={{ margin: 0 }}>
                {t('boost.preview.intro')}
              </p>
              {active && (
                <AsyncButton icon={Undo2} onRun={() => run(t('boost.preview.restoreRun'), () => invoke('boost:restore'), t('boost.preview.restoreDone'))}>
                  {t('boost.preview.restoreNow')}
                </AsyncButton>
              )}
              <Badge tone="accent">{bc.auto ? t('boost.preview.untilApplyAuto') : t('boost.preview.untilApply')}</Badge>
            </div>
          )}
        </Card>
      </div>

      {/* cpulimit: begin (for every game; uses this page's process picker) */}
      <div style={{ marginTop: 16 }}>
        <CpuLimitCard picker={(p) => <ProcessPicker {...p} />} />
      </div>
      {/* cpulimit: end */}

      {/* setup: begin */}
      <div style={{ marginTop: 16 }}>
        <Level min="advanced"><SetupChecksCard /></Level>
      </div>
      {/* setup: end */}

      {/* boost2: begin */}
      <div style={{ marginTop: 16 }}>
        <Level min="advanced"><div data-search-id="boost.tuning"><AdvancedBoost gameId={gameId} gameName={game.name} model={advanced} /></div></Level>
      </div>
      {/* boost2: end */}
      {/* schedab: begin */}
      <div style={{ marginTop: 16 }}>
        <Level min="advanced"><SchedCard gameId={gameId} gameName={game.name} /></Level>
      </div>
      {/* schedab: end */}
      {/* tune: begin */}
      <div style={{ marginTop: 16 }}>
        <Level min="advanced"><AutoTuneCard gameId={gameId} gameName={game.name} /></Level>
      </div>
      {/* tune: end */}

      {/* bottleneck: begin */}
      <div style={{ marginTop: 16 }}>
        <Level min="advanced"><BottleneckForGame gameId={gameId} gameName={game.name} /></Level>
      </div>
      {/* bottleneck: end */}

      {picker && (
        <ProcessPicker
          title={picker === 'close' ? t('boost.picker.titleClose') : t('boost.picker.titleSuspend')}
          exclude={[...bc.closeApps, ...bc.suspendApps, game.exe]}
          onClose={() => setPicker(null)}
          onPick={(name) => {
            if (picker === 'close') save({ ...bc, closeApps: [...bc.closeApps, name] })
            else save({ ...bc, suspendApps: [...bc.suspendApps, name] })
          }}
        />
      )}
    </div>
  )
}
