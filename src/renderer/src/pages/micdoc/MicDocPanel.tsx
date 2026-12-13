/**
 * micdoc: "Windows audio is broken for this mic". When the voice changer cannot open a microphone, or the
 * microphone engine stays silent after its own restarts, the main process checks the mic's Windows endpoint
 * (read-only) and this shows what it found, on the Audio page (every tab) and in the Doctor.
 *
 * Basic: the sentence ("Windows can't open <mic> for apps ... found: Voice Clarity, Sonar APO"), the next step,
 * "Open this mic's sound settings" and "Restart Windows audio" (asked first: all sound stops for a few seconds).
 * Advanced: the steps of the last restart. Debug: the engine's own error text and what was read from the registry.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { AudioLines, RefreshCw, RotateCcw, Settings2, X } from 'lucide-react'
import { micDocVerdict, type MicDocState } from '../../../../shared/micdoc'
import { errorMessage, invoke, on } from '../../api'
import { AsyncButton, Button, Card, Modal, Notice } from '../../components/ui'
import { StatusChip } from '../../components/ds'
import { Level } from '../../levels'
import { useI18n, useT } from '../../i18n'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

export function useMicDoc(): { state: MicDocState | null; setState: (s: MicDocState) => void; error: string | null } {
  const [state, setState] = useState<MicDocState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const off = on('micdoc:state', (s) => {
      if (alive) setState(s)
    })
    invoke('micdoc:get').then(
      (s) => {
        if (alive) setState((cur) => cur ?? s)
      },
      (e: unknown) => {
        if (alive) setError(errorMessage(e))
      }
    )
    return () => {
      alive = false
      off()
    }
  }, [])
  return { state, setState, error }
}

/** "Restart Windows audio?": all sound stops for a few seconds; Vizor's engines start again by themselves. */
function RestartDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: () => void }): ReactNode {
  const t = useT()
  return (
    <Modal
      title={t('micdoc.ui.confirmTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('micdoc.ui.cancel')}
          </Button>
          <Button variant="primary" icon={RotateCcw} onClick={onConfirm}>
            {t('micdoc.ui.restart')}
          </Button>
        </>
      }
    >
      <div className="stack tight">
        <p style={{ margin: 0 }}>{t('micdoc.ui.confirmBody')}</p>
        <p className="small muted" style={{ margin: 0 }}>
          {t('micdoc.ui.confirmEngines')}
        </p>
        <p className="small muted" style={{ margin: 0 }}>
          {t('micdoc.ui.confirmHelper')}
        </p>
      </div>
    </Modal>
  )
}

/** The two actions, shared by the notice and the Doctor card. */
function Actions({ state, setState, run, showDismiss }: { state: MicDocState; setState: (s: MicDocState) => void; run: Run; showDismiss: boolean }): ReactNode {
  const t = useT()
  const [asking, setAsking] = useState(false)
  const restarting = state.restart.phase === 'running'
  const restart = (): void => {
    setAsking(false)
    void run(t('micdoc.ui.restart'), () => invoke('micdoc:restartAudio'), t('micdoc.restart.ok')).then((s) => s && setState(s))
  }
  return (
    <>
      <div className="btn-row">
        <AsyncButton size="small" icon={Settings2} onRun={() => run(t('micdoc.ui.openSettings'), () => invoke('micdoc:openSettings'))}>
          {t('micdoc.ui.openSettings')}
        </AsyncButton>
        <Button size="small" variant="primary" icon={RotateCcw} busy={restarting} disabled={restarting} onClick={() => setAsking(true)}>
          {restarting ? t('micdoc.ui.restarting') : t('micdoc.ui.restart')}
        </Button>
        <Level min="advanced">
          <AsyncButton size="small" variant="ghost" icon={RefreshCw} disabled={state.checking} onRun={() => run(t('micdoc.ui.recheck'), () => invoke('micdoc:recheck')).then((s) => s && setState(s))}>
            {t('micdoc.ui.recheck')}
          </AsyncButton>
        </Level>
        {showDismiss && (
          <Button size="small" variant="ghost" icon={X} onClick={() => void run(t('micdoc.ui.dismiss'), () => invoke('micdoc:dismiss')).then((s) => s && setState(s))}>
            {t('micdoc.ui.dismiss')}
          </Button>
        )}
      </div>
      {asking && <RestartDialog onClose={() => setAsking(false)} onConfirm={restart} />}
    </>
  )
}

/** The last restart: one sentence (Basic) and every step (Advanced). */
function RestartResult({ state }: { state: MicDocState }): ReactNode {
  const t = useT()
  const r = state.restart
  if (r.phase === 'idle') return null
  if (r.phase === 'running') return <p className="small muted" role="status" style={{ margin: 0 }}>{t('micdoc.ui.restartingLong')}</p>
  return (
    <div className="stack tight" role="status">
      <p className="small" style={{ margin: 0 }}>
        <StatusChip tone={r.phase === 'ok' ? 'ok' : 'danger'}>{r.phase === 'ok' ? t('micdoc.ui.restartOk') : t('micdoc.ui.restartFailed')}</StatusChip> {r.message}
      </p>
      <Level min="advanced">
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }} aria-label={t('micdoc.ui.steps')}>
          {r.steps.map((s) => (
            <li key={s.id}>
              {s.ok ? t('micdoc.ui.stepOk') : t('micdoc.ui.stepFailed')} {s.text}
            </li>
          ))}
        </ul>
      </Level>
    </div>
  )
}

/** Debug: the engine's own text and what was read from the registry. */
function RawDetails({ state }: { state: MicDocState }): ReactNode {
  const { t, fmt } = useI18n()
  const p = state.problem
  const c = state.check
  if (p === null && c === null) return null
  const e = c?.endpoint ?? null
  return (
    <Level min="debug">
      <details>
        <summary className="small">{t('micdoc.ui.raw')}</summary>
        <dl className="small mono" style={{ margin: '6px 0 0', display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '2px 12px', wordBreak: 'break-word' }}>
          {p && (
            <>
              <dt>{t('micdoc.ui.rawSource')}</dt>
              <dd style={{ margin: 0 }}>{`${p.source} / ${p.kind} / ${fmt.date(new Date(p.at), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}</dd>
              <dt>{t('micdoc.ui.rawError')}</dt>
              <dd style={{ margin: 0 }}>{p.detail}</dd>
            </>
          )}
          {c && (
            <>
              <dt>{t('micdoc.ui.rawDevice')}</dt>
              <dd style={{ margin: 0 }}>{c.device}</dd>
              <dt>{t('micdoc.ui.rawEndpoint')}</dt>
              <dd style={{ margin: 0 }}>{e ? `${e.id} (${e.state}, ${e.enhancementsOff ? 'Disable_SysFx=1' : 'Disable_SysFx=0'})` : c.error ?? t('micdoc.ui.rawNone')}</dd>
              <dt>{t('micdoc.ui.rawEffects')}</dt>
              <dd style={{ margin: 0 }}>{e && e.effects.length > 0 ? e.effects.map((x) => `${x.name}: ${x.ref}`).join('; ') : t('micdoc.ui.rawNone')}</dd>
              <dt>{t('micdoc.ui.rawInstalled')}</dt>
              <dd style={{ margin: 0 }}>{c.installed.length > 0 ? c.installed.join(', ') : t('micdoc.ui.rawNone')}</dd>
            </>
          )}
        </dl>
      </details>
    </Level>
  )
}

/** What the check says, with the next step; a spinner line while it reads. */
function Finding({ state }: { state: MicDocState }): ReactNode {
  const t = useT()
  const v = micDocVerdict(state.problem, state.check, t)
  if (v === null) return <p className="small muted" style={{ margin: 0 }}>{t('micdoc.ui.checking')}</p>
  return (
    <div className="stack tight">
      <p style={{ margin: 0 }}>{v.text}</p>
      <p className="small" style={{ margin: 0 }}>
        <strong>{t('micdoc.ui.next')}</strong> {v.todo}
      </p>
    </div>
  )
}

/** The Audio page (every tab): shown while a mic Windows will not open (or that stays silent) is known. */
export function MicDocNotice({ run }: { run: Run }): ReactNode {
  const t = useT()
  const { state, setState } = useMicDoc()
  if (state === null || (state.problem === null && state.restart.phase !== 'running')) return null
  const p = state.problem
  const device = p === null ? '' : p.device.replace(/^\s*\[[^\]]+\]\s*/, '')
  const v = micDocVerdict(p, state.check, t)
  return (
    <div className="micdoc-notice" data-search-id="micdoc.notice"> {/* psound: spaced by the Audio page's notice stack */}
      <Notice tone={p?.kind === 'silent' ? 'warn' : 'danger'} title={v?.title ?? (p ? t('micdoc.verdict.title', { device }) : t('micdoc.ui.restartingTitle'))}>
        <div className="stack tight">
          {p && <Finding state={state} />}
          {state.safeMode && <p className="small muted" style={{ margin: 0 }}>{t('micdoc.ui.safeMode')}</p>}
          <Actions state={state} setState={setState} run={run} showDismiss={p !== null} />
          <RestartResult state={state} />
          <RawDetails state={state} />
        </div>
      </Notice>
    </div>
  )
}

/** Doctor: the same finding, the actions, and a check of the chosen mic on request. */
export function MicDocCard({ run }: { run: Run }): ReactNode {
  const t = useT()
  const { state, setState, error } = useMicDoc()
  return (
    <Card title={t('micdoc.doctor.title')} icon={AudioLines} searchId="micdoc.doctor">
      <div className="stack">
        {error && (
          <Notice tone="danger" title={t('micdoc.ui.couldNotLoad')}>
            {error}
          </Notice>
        )}
        {state && (
          <>
            {state.problem ? <Finding state={state} /> : <p className="small muted" style={{ margin: 0 }}>{t('micdoc.doctor.none')}</p>}
            {state.problem === null && state.check !== null && <CheckSummary state={state} />}
            {state.safeMode && <p className="small muted" style={{ margin: 0 }}>{t('micdoc.ui.safeMode')}</p>}
            <p className="small muted" style={{ margin: 0 }}>
              {t('micdoc.ui.cardHint')}
            </p>
            <Actions state={state} setState={setState} run={run} showDismiss={state.problem !== null} />
            <RestartResult state={state} />
            <RawDetails state={state} />
          </>
        )}
      </div>
    </Card>
  )
}

/** A check made on request while no problem is known: what Windows has for the mic. */
function CheckSummary({ state }: { state: MicDocState }): ReactNode {
  const t = useT()
  const c = state.check
  if (c === null) return null
  const device = c.device.replace(/^\s*\[[^\]]+\]\s*/, '')
  if (c.error !== null) return <p className="small" style={{ margin: 0 }}>{t('micdoc.verdict.unreadable', { error: c.error })}</p>
  if (c.endpoint === null) return <p className="small" style={{ margin: 0 }}>{t('micdoc.verdict.notFound', { device })}</p>
  const effects = [...new Set([...c.endpoint.effects.map((e) => e.name), ...c.installed])]
  return (
    <p className="small" style={{ margin: 0 }}>
      {t('micdoc.ui.summary', {
        device,
        state: t(`micdoc.state.${c.endpoint.state}`),
        effects: effects.length > 0 ? effects.join(', ') : t('micdoc.ui.rawNone'),
        enhancements: c.endpoint.enhancementsOff ? t('micdoc.ui.enhOff') : t('micdoc.ui.enhOn')
      })}
    </p>
  )
}
