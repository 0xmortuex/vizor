/**
 * appout: "Each app's device" on Audio › App volumes. Every running app with sound gets an output
 * dropdown ("Default" + the playback devices) and, in Advanced, an input dropdown. Windows itself
 * sends the app's sound there (Settings › Sound › Volume mixer); no virtual cable is needed.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Headphones, RotateCcw } from 'lucide-react'
import type { AppOutApp, AppOutDevice, AppOutFlow, AppOutState } from '../../../../shared/appout'
import { errorMessage, invoke } from '../../api'
import { Badge, Button, Card, Notice, Spinner } from '../../components/ui'
import { HelpLine } from '../../components/ds' // psound
import { Level } from '../../levels'
import { useT } from '../../i18n'
import './appout.css'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

const POLL_MS = 8000
const DEFAULT = ''

function DeviceSelect({ app, flow, devices, onPick, disabled }: { app: AppOutApp; flow: AppOutFlow; devices: AppOutDevice[]; onPick: (exe: string, flow: AppOutFlow, id: string | null) => void; disabled: boolean }): ReactNode {
  const t = useT()
  const now = flow === 'output' ? app.output : app.input
  const known = now === null || devices.some((d) => d.id.toLowerCase() === now.toLowerCase())
  return (
    <label className="appout-pick small">
      <span>{flow === 'output' ? t('appout.output') : t('appout.input')}</span>
      <select
        className="input"
        aria-label={t(flow === 'output' ? 'appout.outputOf' : 'appout.inputOf', { app: app.name })}
        value={now ?? DEFAULT}
        disabled={disabled}
        onChange={(e) => onPick(app.exe, flow, e.target.value === DEFAULT ? null : e.target.value)}
      >
        <option value={DEFAULT}>{t('appout.default')}</option>
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
        {!known && now !== null && <option value={now}>{t('appout.notConnectedOption')}</option>}
      </select>
    </label>
  )
}

function AppRow({ app, state, onPick, busy }: { app: AppOutApp; state: AppOutState; onPick: (exe: string, flow: AppOutFlow, id: string | null) => void; busy: boolean }): ReactNode {
  const t = useT()
  return (
    <div className="appout-row">
      <div className="appout-name">
        <strong>{app.name}</strong>
        <span className="small muted">{app.exe}</span>
        <span className="appout-badges">
          <Badge tone={app.playing ? 'ok' : 'default'}>{app.playing ? t('appout.playing') : t('appout.quiet')}</Badge>
          {app.changed && <Badge tone="accent">{t('appout.changed')}</Badge>}
        </span>
      </div>
      <div className="appout-picks">
        <DeviceSelect app={app} flow="output" devices={state.outputs} onPick={onPick} disabled={busy} />
        <Level min="advanced">
          <DeviceSelect app={app} flow="input" devices={state.inputs} onPick={onPick} disabled={busy} />
        </Level>
      </div>
      {app.error !== null && (
        <div className="appout-error">
          <Notice tone="danger">{app.error}</Notice>
        </div>
      )}
      {app.error === null && app.restartHint && <p className="appout-note small muted">{t('appout.restartHint', { app: app.name })}</p>}
    </div>
  )
}

export function AppOutCard({ run }: { run: Run }): ReactNode {
  const t = useT()
  const [state, setState] = useState<AppOutState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<string | null>(null)
  const loading = useRef(false)

  const refresh = useCallback(async (): Promise<void> => {
    if (loading.current) return
    loading.current = true
    try {
      setState(await invoke('appout:state'))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      loading.current = false
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  const pick = (exe: string, flow: AppOutFlow, id: string | null): void => {
    setBusy(true)
    // A failure is shown on the app's row too (the state below carries it).
    void run(t('appout.setRun'), () => invoke('appout:set', { exe, flow, id }))
      .then((s) => (s ? setState(s) : refresh()))
      .finally(() => setBusy(false))
  }

  const resetAll = (): void => {
    setBusy(true)
    void run(t('appout.resetRun'), () => invoke('appout:resetAll'))
      .then((r) => {
        if (!r) return refresh()
        setState(r.state)
        setLast(r.problems.length > 0 ? t('appout.resetProblems', { count: r.changed, problems: r.problems.join('; ') }) : t('appout.resetDone', { count: r.changed }))
        return undefined
      })
      .finally(() => setBusy(false))
  }

  const head = { title: t('appout.title'), icon: Headphones }

  if (state === null) {
    return (
      <Card {...head} searchId="audio.appout">
        {error !== null ? (
          <Notice tone="danger" title={t('appout.loadError')}>
            {error}
          </Notice>
        ) : (
          <Spinner label={t('appout.loading')} />
        )}
      </Card>
    )
  }

  const anyOwn = state.apps.some((a) => a.output !== null || a.input !== null)

  return (
    <Card
      {...head}
      searchId="audio.appout"
      actions={
        state.supported ? (
          <span data-search-id="audio.appout.reset">
            <Button size="small" icon={RotateCcw} disabled={busy || !anyOwn} onClick={resetAll}>
              {t('appout.resetAll')}
            </Button>
          </span>
        ) : undefined
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <div className="small muted stack tight">
          <HelpLine text={t('appout.intro')} /> {/* psound: text diet */}
        </div>
        {state.safeMode && (
          <Notice tone="info" title={t('appout.safeMode')}>
            {t('appout.safeModeBody')}
          </Notice>
        )}
        {!state.supported && (
          <Notice tone="warn" title={t('appout.unsupported')}>
            {state.problem}
          </Notice>
        )}
        {state.supported && state.problem !== null && (
          <Notice tone="danger" title={t('appout.fileProblem')}>
            {state.problem}
            <div style={{ marginTop: 8 }}>
              <Button size="small" variant="danger" onClick={() => void run(t('appout.resetBrokenRun'), () => invoke('appout:resetBroken')).then((s) => s && setState(s))}>
                {t('appout.resetBroken')}
              </Button>
            </div>
          </Notice>
        )}
        {error !== null && (
          <Notice tone="warn" title={t('appout.refreshError')}>
            {error}
          </Notice>
        )}
        {state.activeGames.length > 0 && (
          <Notice tone="info" title={t('appout.gameActive')}>
            {t('appout.gameActiveBody', { games: state.activeGames.join(', ') })}
          </Notice>
        )}
        {state.pending.length > 0 && (
          <Notice tone="info" title={t('appout.pending')}>
            {t('appout.pendingBody', { apps: state.pending.map((p) => p.name).join(', ') })}
          </Notice>
        )}
        {state.supported &&
          (state.apps.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              {t('appout.noApps')}
            </p>
          ) : (
            <div className="appout-list">
              {state.apps.map((a) => (
                <AppRow key={a.exe} app={a} state={state} onPick={pick} busy={busy} />
              ))}
            </div>
          ))}
        {last !== null && (
          <p className="small muted" style={{ margin: 0 }} role="status">
            {last}
          </p>
        )}
        {state.supported && (
          <p className="small muted" style={{ margin: 0 }}>
            {t('appout.restartNote')}
          </p>
        )}
        <Level min="debug">
          <p className="small muted" style={{ margin: 0 }}>
            {t('appout.debugLine', { build: String(state.build), variant: state.variant ?? '-', outputs: String(state.outputs.length), inputs: String(state.inputs.length), changed: String(state.changedCount) })}
          </p>
        </Level>
      </div>
    </Card>
  )
}
