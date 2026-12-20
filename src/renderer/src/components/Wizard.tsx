/**
 * The setup wizard (rules: src/shared/wizard.ts). One question per full screen, every step skippable,
 * progress dots, Back / Next. It replaces the old getting-started tour and the Dashboard's "Set up" card.
 *
 *  - A new install sees it once at the first start. An existing install is never forced through it: it gets a
 *    banner offering it once (WizardBanner), which can be dismissed.
 *  - Finishing or closing it is remembered in guide.json (`wizard`); Settings and the search open it again.
 *  - Every install button reuses the existing flows: the VB-Cable and Zapret cards (DependencyCard), the admin
 *    helper's setup (helper:install), the library's profile creation (library:createProfile).
 */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check, CircleCheck, Gamepad2, Lock, X } from 'lucide-react'
import { APP_NAME } from '../../../shared/app'
import { idleStatus, type DepId, type DepStatus } from '../../../shared/deps'
import { LANGUAGE_NAMES, LANGUAGES } from '../../../shared/i18n'
import { defaultSelection, resolveGameExe } from '../../../shared/library'
import type { DetectionResult, HelperState } from '../../../shared/types'
import type { GamePreset } from '../../../shared/preset-schema'
import { backStep, currentStep, goToStep, isLastStep, nextStep, skipStep, startWizard, wizardOffer, wizardSummary, WIZARD_STEPS, type WizardState, type WizardStepId } from '../../../shared/wizard'
import { invoke } from '../api'
import { useGuide } from '../hooks'
import { useI18n } from '../i18n'
import { useLevel } from '../levels'
import { useApp } from '../state'
import { LayoutPicker, ThemePicker } from '../pages/LookCard'
import { DependencyCard } from './DependencyCard'
import { HardwareCard } from '../pages/pivottools/HardwareCard' // pivottools
import { StatusChip } from './ds'
import { AsyncButton, Button, CheckRow, Notice, Spinner, SwitchRow } from './ui'
import { SHOW_WIZARD_EVENT } from './wizard-events'
import { Logo } from './Shell'
import { SavesWizardStep } from '../pages/saves/SavesUi' // saves
import './wizard.css'

interface WizardCtx {
  bannerShown: boolean
  open: () => void
  dismissBanner: () => Promise<unknown>
}

const Ctx = createContext<WizardCtx | null>(null)

/** Decides whether the wizard or its banner shows, and draws the wizard. Wrap the app's frame in it. */
export function WizardProvider({ children }: { children: ReactNode }): ReactNode {
  const { data, info, run } = useApp()
  const { t } = useI18n()
  const guide = useGuide()
  const [state, setState] = useState<WizardState | null>(null)
  const decided = useRef(false)
  const file = guide.state?.file

  // At start: open it for a new install, or remember that an existing install was offered the banner.
  useEffect(() => {
    if (decided.current || !guide.state || guide.state.loadError) return
    decided.current = true
    const offer = wizardOffer({ file: guide.state.file, settings: data.settings, safeMode: info.safeMode, force: guide.state.forceWizard })
    if (offer === 'wizard') setState(startWizard())
    else if (offer === 'banner' && guide.state.file.wizard === undefined) void run(t('ui.wizard.rememberRun'), () => guide.update({ wizard: 'banner' }))
  }, [guide, data.settings, info.safeMode, run, t])

  useEffect(() => {
    const show = (): void => setState(startWizard())
    window.addEventListener(SHOW_WIZARD_EVENT, show)
    return () => window.removeEventListener(SHOW_WIZARD_EVENT, show)
  }, [])

  const remember = useCallback((mark: 'done' | 'skipped') => run(t('ui.wizard.rememberRun'), () => guide.update({ wizard: mark })), [guide, run, t])

  const finish = (): void => {
    setState(null)
    void remember('done')
  }
  const close = (): void => {
    setState(null)
    // closing never undoes a finished setup
    if (file?.wizard !== 'done') void remember('skipped')
  }

  const value = useMemo<WizardCtx>(
    () => ({
      // safe mode shows nothing unless VIZOR_SHOW_WIZARD=1 (docs/DESIGN.md)
      bannerShown: (!info.safeMode || guide.state?.forceWizard === true) && file?.wizard === 'banner' && state === null,
      open: () => setState(startWizard()),
      dismissBanner: () => remember('skipped')
    }),
    [info.safeMode, guide.state?.forceWizard, file?.wizard, state, remember]
  )

  return (
    <Ctx.Provider value={value}>
      {children}
      {state && <WizardScreen state={state} setState={setState} onFinish={finish} onClose={close} />}
    </Ctx.Provider>
  )
}

function useWizard(): WizardCtx {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWizard outside WizardProvider')
  return v
}

/** The one-time offer to an existing install, at the top of the page. */
export function WizardBanner(): ReactNode {
  const w = useWizard()
  const { t } = useI18n()
  if (!w.bannerShown) return null
  return (
    <div className="wizard-banner" role="region" aria-label={t('ui.wizard.banner.title')}>
      <div className="grow">
        <strong>{t('ui.wizard.banner.title')}</strong>
        <p>{t('ui.wizard.banner.text')}</p>
      </div>
      <Button variant="primary" onClick={w.open}>
        {t('ui.wizard.banner.open')}
      </Button>
      <AsyncButton variant="ghost" onRun={w.dismissBanner}>
        {t('ui.wizard.banner.dismiss')}
      </AsyncButton>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- the screen

function WizardScreen({ state, setState, onFinish, onClose }: { state: WizardState; setState: (s: WizardState) => void; onFinish: () => void; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const step = currentStep(state)
  const titleId = useId()
  const root = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const last = isLastStep(state)
  const onCloseRef = useRef(onClose)
  // read while rendering, before the heading effect below moves focus into the wizard
  const prevFocus = useRef(document.activeElement as HTMLElement | null)
  onCloseRef.current = onClose

  // a new step: its heading gets focus, so a screen reader reads the question
  useEffect(() => {
    heading.current?.focus()
  }, [step])

  // Esc closes (counts as skipped); Tab stays inside the wizard
  useEffect(() => {
    const prev = prevFocus.current
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
      }
      if (e.key === 'Tab' && root.current) {
        const items = [...root.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
        const first = items[0]
        const end = items[items.length - 1]
        if (!first || !end) return
        if (e.shiftKey && (document.activeElement === first || !root.current.contains(document.activeElement))) {
          e.preventDefault()
          end.focus()
        } else if (!e.shiftKey && document.activeElement === end) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      prev?.focus()
    }
  }, [])

  const stepName = (id: WizardStepId): string => t(`ui.wizard.step.${id}`)

  return (
    <div className="wizard" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={root}>
      <div className="wizard-top">
        <span className="wizard-brand">
          <Logo size={22} />
          {APP_NAME}
        </span>
        <span className="wizard-count">{t('ui.wizard.stepOf', { n: state.index + 1, total: WIZARD_STEPS.length })}</span>
        <button type="button" className="wizard-close" aria-label={t('ui.wizard.close')} title={t('ui.wizard.close')} onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="wizard-body">
        <div className="wizard-step" data-step={step}>
          <StepBody step={step} titleId={titleId} heading={heading} state={state} setState={setState} />
        </div>
      </div>
      <div className="wizard-foot">
        <Button variant="ghost" disabled={state.index === 0} onClick={() => setState(backStep(state))}>
          {t('ui.wizard.back')}
        </Button>
        <ol className="wizard-dots" aria-label={t('ui.wizard.progress')}>
          {WIZARD_STEPS.map((id, i) => (
            <li key={id}>
              <button
                type="button"
                aria-label={t('ui.wizard.dot', { n: i + 1, name: stepName(id) })}
                aria-current={i === state.index ? 'step' : undefined}
                data-outcome={state.outcomes[id]}
                onClick={() => setState(goToStep(state, id))}
              />
            </li>
          ))}
        </ol>
        {!last && (
          <Button variant="ghost" onClick={() => setState(skipStep(state))}>
            {t('ui.wizard.skip')}
          </Button>
        )}
        {last ? (
          <Button variant="primary" onClick={onFinish}>
            {t('ui.wizard.finish')}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setState(nextStep(state))}>
            {t('ui.wizard.next')}
          </Button>
        )}
      </div>
    </div>
  )
}

function StepHead({ titleId, heading, title, text }: { titleId: string; heading: RefObject<HTMLHeadingElement | null>; title: string; text: string }): ReactNode {
  return (
    <header className="wizard-head">
      <h1 id={titleId} ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p>{text}</p>
    </header>
  )
}

function StepBody({ step, titleId, heading, state, setState }: { step: WizardStepId; titleId: string; heading: RefObject<HTMLHeadingElement | null>; state: WizardState; setState: (s: WizardState) => void }): ReactNode {
  const { t } = useI18n()
  const head = (title: string, text: string): ReactNode => <StepHead titleId={titleId} heading={heading} title={title} text={text} />
  switch (step) {
    case 'language':
      return (
        <>
          {head(t('ui.wizard.language.title'), t('ui.wizard.language.text'))}
          <LanguageStep />
        </>
      )
    case 'look':
      return (
        <>
          {head(t('ui.wizard.look.title'), t('ui.wizard.look.text'))}
          <div className="stack">
            <ThemePicker />
            <LayoutPicker />
          </div>
        </>
      )
    case 'level':
      return (
        <>
          {head(t('ui.wizard.level.title'), t('ui.wizard.level.text'))}
          <LevelStep />
        </>
      )
    case 'requirements':
      return (
        <>
          {head(t('ui.wizard.req.title'), t('ui.wizard.req.text'))}
          <RequirementsStep />
        </>
      )
    case 'games':
      return (
        <>
          {head(t('ui.wizard.games.title'), t('ui.wizard.games.text'))}
          <GamesStep />
        </>
      )
    // saves: begin (the answer sets the Settings switch, then the wizard moves on)
    case 'saves':
      return (
        <>
          {head(t('saves.wizard.title'), t('saves.wizard.text'))}
          <SavesWizardStep onAnswered={() => setState(nextStep(state))} />
        </>
      )
    // saves: end
    case 'startup':
      return (
        <>
          {head(t('ui.wizard.startup.title'), t('ui.wizard.startup.text'))}
          <StartupStep />
        </>
      )
    case 'done':
      return (
        <>
          {head(t('ui.wizard.done.title'), t('ui.wizard.done.text'))}
          <DoneStep state={state} setState={setState} />
        </>
      )
  }
}

/** A big two-or-more choice: each option is a pressed/unpressed button. */
function ChoiceGrid<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; title: string; text?: string }[]; onChange: (v: T) => void }): ReactNode {
  return (
    <div className="wizard-choices" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="wizard-choice" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          <span className="wizard-choice-title">
            {o.title}
            {value === o.value && <Check size={18} aria-hidden="true" />}
          </span>
          {o.text && <span className="wizard-choice-text">{o.text}</span>}
        </button>
      ))}
    </div>
  )
}

function LanguageStep(): ReactNode {
  const { run } = useApp()
  const { t, lang } = useI18n()
  return (
    <ChoiceGrid
      label={t('ui.wizard.step.language')}
      value={lang}
      onChange={(language) => void run(t('settings.appearance.language'), () => invoke('settings:update', { language }))}
      options={LANGUAGES.map((l) => ({ value: l, title: LANGUAGE_NAMES[l] }))}
    />
  )
}

function LevelStep(): ReactNode {
  const { t } = useI18n()
  const lv = useLevel()
  return (
    <ChoiceGrid
      label={t('ui.level.label')}
      value={lv.uiLevel}
      onChange={(l) => void lv.setUiLevel(l)}
      options={[
        { value: 'basic', title: t('ui.level.basic'), text: t('ui.wizard.level.basicText') },
        { value: 'advanced', title: t('ui.level.advanced'), text: t('ui.wizard.level.advancedText') }
      ]}
    />
  )
}

// ---------------------------------------------------------------------------------------------- requirements

/** Installed / Not installed of a dependency, read the way its card reads it. */
function useDepPhase(id: DepId): DepStatus {
  const { run, info } = useApp()
  const [s, setS] = useState<DepStatus>(() => idleStatus(id))
  useEffect(() => {
    let live = true
    void run(id, async () => {
      const first = await invoke('deps:status', id)
      if (live) setS(first)
      if (id === 'vbcable' && !info.safeMode) {
        const again = await invoke('deps:recheck', id)
        if (live) setS(again)
      }
    })
    return () => {
      live = false
    }
  }, [id, run, info.safeMode])
  return s
}

function ReqRow({ title, why, chip, children }: { title: string; why: string; chip: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <section className="wizard-req" aria-label={title}>
      <div className="wizard-req-top">
        <div className="grow">
          <h2>{title}</h2>
          <p>{why}</p>
        </div>
        {chip}
      </div>
      {children}
    </section>
  )
}

function DepReq({ id, title, why }: { id: DepId; title: string; why: string }): ReactNode {
  const { t } = useI18n()
  const s = useDepPhase(id)
  const [open, setOpen] = useState(false)
  const [live, setLive] = useState<DepStatus | null>(null)
  const phase = (live ?? s).phase
  const installed = phase === 'installed'
  return (
    <ReqRow title={title} why={why} chip={<StatusChip tone={installed ? 'ok' : 'off'}>{installed ? t('ui.wizard.req.installed') : t('ui.wizard.req.missing')}</StatusChip>}>
      {!installed && !open && (
        <div className="btn-row">
          <Button variant="primary" onClick={() => setOpen(true)}>
            {t('ui.wizard.req.install')}
          </Button>
        </div>
      )}
      {open && <DependencyCard id={id} onStatus={setLive} />}
    </ReqRow>
  )
}

function helperInstalled(h: HelperState): boolean {
  return h === 'installed' || h === 'connected' || h === 'starting'
}

function HelperReq(): ReactNode {
  const { status, info, run } = useApp()
  const { t } = useI18n()
  const installed = helperInstalled(status.helper.state)
  return (
    <ReqRow title={t('ui.wizard.req.helper')} why={t('ui.wizard.req.helperWhy')} chip={<StatusChip tone={installed ? 'ok' : 'off'}>{installed ? t('ui.wizard.req.installed') : t('ui.wizard.req.missing')}</StatusChip>}>
      {!installed && (
        <div className="btn-row">
          <AsyncButton variant="primary" icon={Lock} disabled={info.safeMode} onRun={() => run(t('ui.wizard.req.helperRun'), () => invoke('helper:install'), t('ui.wizard.req.helperDone'))}>
            {t('ui.wizard.req.helperInstall')}
          </AsyncButton>
          {info.safeMode && <span className="small muted">{t('ui.wizard.req.safeMode')}</span>}
        </div>
      )}
    </ReqRow>
  )
}

function ZapretReq(): ReactNode {
  const { t } = useI18n()
  const [need, setNeed] = useState<'yes' | 'no' | null>(null)
  return (
    <ReqRow title={t('ui.wizard.req.zapret')} why={t('ui.wizard.req.zapretAsk')} chip={<StatusChip tone="info">{t('ui.wizard.req.optional')}</StatusChip>}>
      <div className="segmented" role="group" aria-label={t('ui.wizard.req.zapretAsk')}>
        <button type="button" aria-pressed={need === 'yes'} onClick={() => setNeed('yes')}>
          {t('ui.wizard.req.zapretYes')}
        </button>
        <button type="button" aria-pressed={need === 'no'} onClick={() => setNeed('no')}>
          {t('ui.wizard.req.zapretNo')}
        </button>
      </div>
      {need === 'yes' && <DependencyCard id="zapret" />}
    </ReqRow>
  )
}

function RequirementsStep(): ReactNode {
  const { t } = useI18n()
  return (
    <div className="stack">
      <DepReq id="vbcable" title={t('ui.wizard.req.vbcable')} why={t('ui.wizard.req.vbcableWhy')} />
      <HelperReq />
      <ZapretReq />
      <ReqRow title={t('ui.wizard.req.lhm')} why={t('ui.wizard.req.lhmWhy')} chip={<StatusChip tone="info">{t('ui.wizard.req.optional')}</StatusChip>} />
      <HardwareCard compact /> {/* pivottools: what this PC has and which features work */}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- games

/** A step that could not read what it needs; the reason is in the toast. */
function LoadFailed({ onRetry }: { onRetry: () => void }): ReactNode {
  const { t } = useI18n()
  return (
    <Notice tone="danger" title={t('ui.wizard.loadFailed')}>
      <Button size="small" onClick={onRetry}>
        {t('ui.wizard.retry')}
      </Button>
    </Notice>
  )
}

function GamesStep(): ReactNode {
  const { data, run } = useApp()
  const { t } = useI18n()
  const [found, setFound] = useState<GamePreset[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [ticked, setTicked] = useState<string[]>([])

  useEffect(() => {
    let live = true
    setFailed(false)
    void run(t('ui.wizard.games.title'), async () => {
      const [lib, det]: [{ presets: GamePreset[] }, DetectionResult] = await Promise.all([invoke('library:get'), invoke('library:detect')])
      if (!live) return true
      const ids = [...new Set(det.games.map((g) => g.presetId))]
      setFound(ids.flatMap((id) => lib.presets.filter((p) => p.id === id)))
      return true
    }).then((ok) => live && ok === undefined && setFailed(true))
    return () => {
      live = false
    }
    // detection runs once per visit of the step, and again on Try again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  if (failed) return <LoadFailed onRetry={() => setAttempt((n) => n + 1)} />
  if (found === null) return <Spinner label={t('ui.wizard.games.scanning')} />
  if (found.length === 0) return <p className="muted">{t('ui.wizard.games.none')}</p>

  const rows = found.map((preset) => ({
    preset,
    exe: resolveGameExe(preset, data.library.confirmedExes),
    added: data.games.some((g) => g.presetId === preset.id)
  }))
  const builtIn = data.bypassProfiles.filter((p) => p.builtIn).map((p) => p.id)
  const toAdd = rows.filter((r) => ticked.includes(r.preset.id) && !r.added && r.exe !== null)

  return (
    <div className="stack">
      <ul className="wizard-games">
        {rows.map((r) => (
          <li key={r.preset.id}>
            <Gamepad2 size={18} aria-hidden="true" />
            {r.added ? (
              <span className="wizard-game-added">
                {r.preset.name}
                <StatusChip tone="ok">{t('ui.wizard.games.added')}</StatusChip>
              </span>
            ) : r.exe === null ? (
              <span className="wizard-game-added">
                {r.preset.name}
                <span className="small muted">{t('ui.wizard.games.needsCheck')}</span>
              </span>
            ) : (
              <CheckRow label={r.preset.name} checked={ticked.includes(r.preset.id)} onChange={(v) => setTicked((x) => (v ? [...x, r.preset.id] : x.filter((y) => y !== r.preset.id)))} />
            )}
          </li>
        ))}
      </ul>
      <div className="btn-row">
        <AsyncButton
          variant="primary"
          disabled={toAdd.length === 0}
          onRun={async () => {
            for (const r of toAdd) {
              if (r.exe === null) continue
              const sel = defaultSelection(r.preset, r.exe, builtIn)
              await run(t('ui.wizard.games.addRun'), () => invoke('library:createProfile', sel))
            }
            setTicked([])
          }}
        >
          {t('ui.wizard.games.add', { count: toAdd.length })}
        </AsyncButton>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- startup

function StartupStep(): ReactNode {
  const { info, run } = useApp()
  const { t } = useI18n()
  const [withWindows, setWithWindows] = useState<boolean | null>(null)
  const [mic, setMic] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setFailed(false)
    const settled = (ok: true | undefined): void => {
      if (live && ok === undefined) setFailed(true)
    }
    void run(t('ui.wizard.startup.windows'), async () => {
      const on = await invoke('app:startWithWindows')
      if (live) setWithWindows(on)
      return true as const
    }).then(settled)
    void run(t('ui.wizard.startup.mic'), async () => {
      const snap = await invoke('mic:snapshot')
      if (live) setMic(snap.app.startProcessing)
      return true as const
    }).then(settled)
    return () => {
      live = false
    }
  }, [run, t, attempt])

  return (
    <div className="stack wizard-startup">
      {failed && <LoadFailed onRetry={() => setAttempt((n) => n + 1)} />}
      <SwitchRow
        title={t('ui.wizard.startup.windows')}
        desc={info.safeMode ? t('ui.wizard.startup.safeMode') : t('ui.wizard.startup.windowsDesc')}
        checked={withWindows === true}
        disabled={withWindows === null || info.safeMode}
        onChange={(v) =>
          void run(t('ui.wizard.startup.windows'), async () => {
            setWithWindows(await invoke('app:setStartWithWindows', v))
          })
        }
      />
      <SwitchRow
        title={t('ui.wizard.startup.mic')}
        desc={t('ui.wizard.startup.micDesc')}
        checked={mic === true}
        disabled={mic === null}
        onChange={(v) =>
          void run(t('ui.wizard.startup.mic'), async () => {
            const snap = await invoke('mic:saveApp', { startProcessing: v })
            setMic(snap.app.startProcessing)
          })
        }
      />
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- done

function DoneStep({ state, setState }: { state: WizardState; setState: (s: WizardState) => void }): ReactNode {
  const { data, status } = useApp()
  const { t } = useI18n()
  const cable = useDepPhase('vbcable').phase === 'installed'
  return (
    <div className="stack">
      <ul className="wizard-summary">
        {wizardSummary(state, { extras: cable || helperInstalled(status.helper.state), games: data.games.length > 0 }).map((s) => (
          <li key={s.id} data-outcome={s.outcome}>
            {s.outcome === 'done' ? <CircleCheck size={18} aria-hidden="true" className="ok" /> : <span className="wizard-skip-mark" aria-hidden="true" />}
            <span className="grow">{t(`ui.wizard.step.${s.id}`)}</span>
            <StatusChip tone={s.outcome === 'done' ? 'ok' : 'off'}>{t(`ui.wizard.done.outcome.${s.outcome}`)}</StatusChip>
            {s.outcome === 'skipped' && (
              <Button size="small" variant="ghost" onClick={() => setState(goToStep(state, s.id))}>
                {t('ui.wizard.done.finishLater', { step: t(`ui.wizard.step.${s.id}`) })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="muted small">{t('ui.wizard.done.reopen')}</p>
    </div>
  )
}
