import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Gamepad2, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import type { MixerApp, MixerSnapshot, MixerRestoreOutcome } from '../../../../shared/mixer'
import { RuleEditor } from './MixerRuleEditor' // volmerge: shared with the game profile panel
import { errorMessage, invoke } from '../../api'
import { Badge, Button, Card, Notice, Spinner } from '../../components/ui'
import { useApp } from '../../state'
import { useI18n, useT } from '../../i18n'
import { HelpLine } from '../../components/ds' // psound
import { Slider } from '../../components/controls'

// mixer: begin
type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

const POLL_MS = 4000

/** One program: a volume slider and a mute button. The change is sent when the slider is let go. */
function AppRow({ app, onSet }: { app: MixerApp; onSet: (exe: string, change: { volume?: number; muted?: boolean }) => void }): ReactNode {
  const { t, fmt } = useI18n()
  const [value, setValue] = useState(app.volume)
  const dragging = useRef(false)
  useEffect(() => {
    if (!dragging.current) setValue(app.volume)
  }, [app.volume])
  const locked = app.protectedReason !== null
  const commit = (): void => {
    dragging.current = false
    if (value !== app.volume) onSet(app.exe, { volume: value })
  }
  const id = `mx-${app.exe}`
  return (
    <div className="mixer-row">
      <div className="mixer-name">
        <strong>{app.name}</strong>
        <span className="small muted"> {app.exe !== 'systemsounds' ? app.exe : ''}</span>
        <span className="mixer-badges">
          <Badge tone={app.playing ? 'ok' : 'default'}>{app.playing ? t('audio.mixer.playing') : t('audio.mixer.quiet')}</Badge>
          {app.sessions > 1 && <Badge>{t('audio.mixer.streams', { count: app.sessions })}</Badge>}
          {app.changed && <Badge tone="accent">{t('audio.mixer.changed')}</Badge>}
        </span>
      </div>
      {locked ? (
        <p className="small muted" style={{ margin: 0 }}>
          {app.protectedReason}
        </p>
      ) : (
        <div className="mixer-controls">
          <Slider
            id={id}
            min={0}
            max={100}
            step={1}
            value={value}
            aria-label={t('audio.mixer.volumeOf', { app: app.name })}
            onPointerDown={() => {
              dragging.current = true
            }}
            onChange={(e) => setValue(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={() => {
              if (dragging.current) commit()
            }}
          />
          <span className="mixer-pct small">{fmt.percent(value)}</span>
          <Button size="small" variant={app.muted ? 'primary' : 'default'} icon={app.muted ? VolumeX : Volume2} onClick={() => onSet(app.exe, { muted: !app.muted })} aria-pressed={app.muted}>
            {app.muted ? t('audio.mixer.muted') : t('audio.mixer.mute')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** The Audio page's App volumes tab: every app making sound with a slider and mute, and a rule per game. */
export function MixerTab({ run }: { run: Run }): ReactNode {
  const { data } = useApp()
  const t = useT()
  const [snap, setSnap] = useState<MixerSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<MixerRestoreOutcome | null>(null)
  const busy = useRef(false)

  const refresh = useCallback(async (): Promise<void> => {
    if (busy.current) return
    busy.current = true
    try {
      setSnap(await invoke('mixer:snapshot'))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      busy.current = false
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  if (error !== null && snap === null) {
    return (
      <Notice tone="danger" title={t('audio.mixer.loadError')}>
        {error}
      </Notice>
    )
  }
  if (snap === null) return <Spinner label={t('audio.mixer.loading')} />

  const set = (exe: string, change: { volume?: number; muted?: boolean }): void => {
    void run(t('audio.mixer.setRun'), () => invoke('mixer:setApp', { exe, ...change })).then((s) => {
      if (s) setSnap(s)
      else void refresh()
    })
  }

  return (
    <div className="lyt-stack">
      <div className="small muted stack tight">
        <HelpLine text={t('audio.mixer.intro')} /> {/* psound: the text diet, the rest behind More */}
      </div>
      {snap.safeMode && (
        <Notice tone="info" title={t('audio.mixer.safeMode')}>
          {t('audio.mixer.safeModeBody')}
        </Notice>
      )}
      {!snap.supported && (
        <Notice tone="warn" title={t('audio.mixer.unsupported')}>
          {t('audio.mixer.unsupportedBody', { problem: snap.problem ?? '' })}
        </Notice>
      )}
      {snap.supported && snap.problem !== null && (
        <Notice tone="danger" title={t('audio.mixer.paused')}>
          {snap.problem}
        </Notice>
      )}
      {error !== null && (
        <Notice tone="warn" title={t('audio.mixer.refreshError')}>
          {error}
        </Notice>
      )}
      {snap.activeGames.length > 0 && (
        <Notice tone="info" title={t('audio.mixer.ruleActive')}>
          {t('audio.mixer.ruleActiveBody', { games: snap.activeGames.join(', ') })}
        </Notice>
      )}

      {snap.supported && (
        <Card searchId="p.sound.audio.mixertab.audio.mixer.appsTitle"
          title={t('audio.mixer.appsTitle')}
          icon={Volume2}
          actions={
            <Button
              size="small"
              icon={RotateCcw}
              disabled={snap.changedCount === 0}
              onClick={() =>
                void run(t('audio.mixer.restoreRun'), () => invoke('mixer:restoreAll'), t('audio.mixer.restoreDone')).then((r) => {
                  if (r) {
                    setLast(r)
                    setSnap(r.snapshot)
                  }
                })
              }
            >
              {snap.changedCount > 0 ? t('audio.mixer.restoreCount', { count: snap.changedCount }) : t('audio.mixer.restore')}
            </Button>
          }
        >
          {snap.apps.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              {t('audio.mixer.noApps')}
            </p>
          ) : (
            <div className="stack mixer-list">
              {snap.apps.map((a) => (
                <AppRow key={a.exe} app={a} onSet={set} />
              ))}
            </div>
          )}
          {last !== null && (
            <p className="small muted" style={{ marginBottom: 0 }}>
              {(() => {
                const text = last.gone > 0 ? t('audio.mixer.putBackGone', { count: last.restored, gone: String(last.gone) }) : t('audio.mixer.putBack', { count: last.restored })
                return last.problems.length > 0 ? t('audio.mixer.putBackProblems', { text, problems: last.problems.join('; ') }) : t('audio.mixer.putBackEnd', { text })
              })()}
            </p>
          )}
        </Card>
      )}

      <Card searchId="p.sound.audio.mixertab.audio.mixer.ruleTitle" title={t('audio.mixer.ruleTitle')} icon={Gamepad2}>
        <div className="small muted stack tight" style={{ marginBottom: 12 }}>
          <HelpLine text={t('audio.mixer.ruleIntro')} title={t('audio.mixer.ruleTitle')} /> {/* psound */}
        </div>
        {data.games.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>
            {t('audio.mixer.noGames')}
          </p>
        ) : (
          <div className="stack">
            {data.games.map((g) => (
              <div key={g.id}>
                <RuleEditor
                  gameId={g.id}
                  gameName={g.name}
                  saved={snap.rules[g.id]?.entries ?? []}
                  apps={snap.apps}
                  onSave={(id, entries) => void run(t('audio.mixer.saveRuleRun'), () => invoke('mixer:saveRule', { gameId: id, entries })).then((s) => s && setSnap(s))}
                />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
// mixer: end
