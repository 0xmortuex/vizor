/**
 * cpulimit: "Keep background apps light while playing" on the Boost page (for every game).
 * Basic: one switch (it starts with the common browsers) and a plain state line.
 * Advanced: the programs with their cap (5-90 %), adding from the running programs, the state per program
 * while a game runs, and how it works. Debug: the log and the raw snapshot. The main process does every
 * change (src/main/cpulimit/).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Feather, Plus, X } from 'lucide-react'
import { CAP_DEFAULT, CAP_MAX, CAP_MIN, type AppCapStatus, type CpuLimitApp, type CpuLimitSettingsPatch, type CpuLimitSnapshot } from '../../../../shared/cpulimit'
import type { Translate } from '../../../../shared/i18n'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Button, Card, Notice, Spinner } from '../../components/ui'
import { BigToggleCard, StatusChip } from '../../components/ds'
import { Level, useLevel } from '../../levels'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import './cpulimit.css'

/** The process picker of the Boost page, passed in so this card does not import the page. */
export type PickerRender = (p: { title: string; exclude: string[]; onPick: (name: string) => void; onClose: () => void }) => ReactNode

function stateLine(t: Translate, snap: CpuLimitSnapshot): { tone: 'on' | 'off' | 'warn' | 'info'; text: string } {
  const s = snap.settings
  if (!s.enabled) return { tone: 'off', text: t('cpulimit.state.off') }
  if (s.apps.length === 0) return { tone: 'warn', text: t('cpulimit.state.empty') }
  if (!snap.active) return { tone: 'on', text: t('cpulimit.state.waiting', { count: s.apps.length }) }
  const capped = snap.apps.reduce((n, a) => n + a.capped, 0)
  const trouble = snap.apps.some((a) => a.state === 'failed' || a.state === 'partly' || a.state === 'released')
  return { tone: trouble ? 'warn' : 'on', text: t('cpulimit.state.active', { count: capped, game: snap.gameName ?? '' }) }
}

/** What one program's line says while a game runs. */
export function appStatusLines(t: Translate, a: AppCapStatus): string[] {
  if (a.state === 'refused' && a.refused) return [t(`cpulimit.refuse.${a.refused}`, { exe: a.exe })]
  if (a.state === 'released') return [t('cpulimit.err.gameJoined', { exe: a.exe })]
  if (a.state === 'not-running') return []
  const lines: string[] = []
  if (a.capped > 0) lines.push(t('cpulimit.status.capped', { count: a.capped, percent: a.percent }))
  if (a.ownJobs > 0) lines.push(t('cpulimit.status.ownJobs', { count: a.ownJobs }))
  if (a.viaHelper > 0) lines.push(t('cpulimit.status.viaHelper', { count: a.viaHelper }))
  for (const f of a.failures) {
    if (f.reason === 'needs-admin') lines.push(t('cpulimit.status.needsAdmin', { count: f.count }))
    else if (f.reason === 'other-job') lines.push(t('cpulimit.status.otherJob', { count: f.count }))
    else lines.push(t('cpulimit.status.error', { count: f.count, code: f.code }))
  }
  return lines
}

function chipOf(a: AppCapStatus): { tone: 'on' | 'off' | 'warn' | 'danger' | 'info'; key: 'capped' | 'partly' | 'notCapped' | 'leftAlone' | 'notRunning' } {
  if (a.state === 'capped') return { tone: 'on', key: 'capped' }
  if (a.state === 'partly') return { tone: 'warn', key: 'partly' }
  if (a.state === 'failed' || a.state === 'released') return { tone: 'danger', key: 'notCapped' }
  if (a.state === 'refused') return { tone: 'info', key: 'leftAlone' }
  return { tone: 'off', key: 'notRunning' }
}

/** Programs that are not (fully) limited while a game runs, for Basic's short warning. */
function troubled(snap: CpuLimitSnapshot): string[] {
  return snap.apps.filter((a) => a.state === 'failed' || a.state === 'partly' || a.state === 'released').map((a) => a.exe)
}

export function useCpuLimit(): { snap: CpuLimitSnapshot | null; error: string | null; reload: () => void; save: (patch: CpuLimitSettingsPatch) => Promise<void> } {
  const { status, run } = useApp()
  const { t } = useI18n()
  const [snap, setSnap] = useState<CpuLimitSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const gamesKey = status.runningGames.map((g) => g.gameId).join(',')
  const reload = useCallback(() => {
    invoke('cpulimit:get').then(
      (s) => {
        setSnap(s)
        setError(null)
      },
      (e: unknown) => setError(errorMessage(e))
    )
  }, [])
  useEffect(() => {
    reload()
    if (gamesKey === '') return
    // While a game runs the caps change on the main side (new processes, the guard): read again now and then.
    const timer = setInterval(reload, 5000)
    return () => clearInterval(timer)
  }, [reload, gamesKey])
  const save = async (patch: CpuLimitSettingsPatch): Promise<void> => {
    const s = await run(t('cpulimit.card.run'), () => invoke('cpulimit:set', patch))
    if (s) setSnap(s)
  }
  return { snap, error, reload, save }
}

/** The cap of one program: typed, saved when it is left or Enter is pressed. */
function PercentInput({ app, onSave }: { app: CpuLimitApp; onSave: (percent: number) => void }): ReactNode {
  const { t } = useI18n()
  const [text, setText] = useState(String(app.percent))
  useEffect(() => setText(String(app.percent)), [app.percent])
  const n = Number(text)
  const valid = Number.isInteger(n) && n >= CAP_MIN && n <= CAP_MAX
  const commit = (): void => {
    if (valid && n !== app.percent) onSave(n)
    else if (!valid) setText(String(app.percent))
  }
  return (
    <label className="cpulimit-pct small">
      <input
        className="input"
        type="number"
        min={CAP_MIN}
        max={CAP_MAX}
        step={5}
        value={text}
        aria-label={t('cpulimit.app.percentAria', { exe: app.exe, min: CAP_MIN, max: CAP_MAX })}
        aria-invalid={!valid || undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
      %
    </label>
  )
}

export function CpuLimitCard({ picker }: { picker: PickerRender }): ReactNode {
  const { t, lang } = useI18n()
  const { data, run } = useApp()
  const { snap, error, reload, save } = useCpuLimit()
  const [picking, setPicking] = useState(false)
  const advanced = useLevel().allows('advanced')
  const apps = snap?.settings.apps ?? []
  const statusOf = (exe: string): AppCapStatus | undefined => snap?.apps.find((a) => a.exe.toLowerCase() === exe.toLowerCase())

  return (
    <Card title={t('cpulimit.card.heading')} icon={Feather} searchId="cpulimit.card">
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {!snap && !error && <Spinner label={t('cpulimit.card.loading')} />}
        {snap?.loadError && (
          <Notice tone="danger" title={t('cpulimit.broken.title', { error: snap.loadError })}>
            <AsyncButton size="small" onRun={() => run(t('cpulimit.broken.resetRun'), () => invoke('cpulimit:resetBroken')).then(reload)}>
              {t('cpulimit.broken.reset')}
            </AsyncButton>
          </Notice>
        )}
        {snap && (
          <>
            {snap.stoppedNote && <Notice tone="warn">{snap.stoppedNote}</Notice>}
            <BigToggleCard
              searchId="cpulimit.switch"
              title={t('cpulimit.card.switch')}
              desc={t('cpulimit.card.desc', { percent: CAP_DEFAULT })}
              checked={snap.settings.enabled}
              onChange={(v) => void save({ enabled: v })}
            />
            <div className="cpulimit-state" role="status">
              <StatusChip tone={stateLine(t, snap).tone}>{snap.settings.enabled ? t('ui.ds.on') : t('ui.ds.off')}</StatusChip>
              <span className="small">{stateLine(t, snap).text}</span>
            </div>
            {snap.settings.enabled && apps.length > 0 && !advanced && (
              <p className="small muted cpulimit-p">{t('cpulimit.card.list', { list: apps.map((a) => `${a.exe} ${a.percent}%`).join(', ') })}</p>
            )}
            {!advanced && troubled(snap).length > 0 && <Notice tone="warn">{t('cpulimit.state.trouble', { list: troubled(snap).join(', ') })}</Notice>}

            <Level min="advanced">
              <div className="stack tight" data-search-id="cpulimit.apps">
                <div className="row between">
                  <span className="small muted" style={{ fontWeight: 600 }}>
                    {t('cpulimit.app.heading')}
                  </span>
                  <Button size="small" icon={Plus} onClick={() => setPicking(true)} disabled={apps.length >= 30}>
                    {t('cpulimit.app.add')}
                  </Button>
                </div>
                {apps.length === 0 ? (
                  <span className="faint small">{t('cpulimit.app.empty')}</span>
                ) : (
                  <ul className="cpulimit-apps">
                    {apps.map((a) => {
                      const st = snap.active ? statusOf(a.exe) : undefined
                      return (
                        <li key={a.exe} className="cpulimit-app">
                          <span className="name">{a.exe}</span>
                          <PercentInput app={a} onSave={(percent) => void save({ apps: apps.map((x) => (x.exe === a.exe ? { ...x, percent } : x)) })} />
                          <Button size="small" variant="ghost" iconOnly icon={X} aria-label={t('cpulimit.app.remove', { exe: a.exe })} onClick={() => void save({ apps: apps.filter((x) => x.exe !== a.exe) })} />
                          {st && (
                            <span className="status small">
                              <StatusChip tone={chipOf(st).tone}>{t(`cpulimit.chip.${chipOf(st).key}`)}</StatusChip>
                              {appStatusLines(t, st).map((line) => (
                                <span key={line}>{line}</span>
                              ))}
                            </span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
              <details className="cpulimit-adv" data-search-id="cpulimit.how">
                <summary className="small">{t('cpulimit.adv.heading')}</summary>
                <div className="stack">
                  <p className="small">{t('cpulimit.adv.what')}</p>
                  <p className="small muted">{t('cpulimit.adv.never')}</p>
                  <p className="small muted">{t('cpulimit.adv.otherJobs')}</p>
                  <p className="small muted">{t('cpulimit.adv.admin')}</p>
                  <p className="small muted">{t('cpulimit.adv.crash')}</p>
                </div>
              </details>
            </Level>
            <Level min="debug">
              <details className="cpulimit-adv">
                <summary className="small">{t('cpulimit.debug.log')}</summary>
                {snap.log.length === 0 ? (
                  <p className="small muted">{t('cpulimit.debug.empty')}</p>
                ) : (
                  <ul className="cpulimit-log small">
                    {snap.log.map((l, i) => (
                      <li key={`${l.at}-${l.event}-${i}`}>
                        <span className="mono">{new Date(l.at).toLocaleString(lang)}</span> {t(`cpulimit.event.${l.event}`)}
                        {l.app ? ` (${l.app})` : ''}
                        {l.detail ? `: ${l.detail}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
              <details className="cpulimit-adv">
                <summary className="small">{t('cpulimit.debug.raw')}</summary>
                <pre className="mono small cpulimit-raw">{JSON.stringify({ ...snap, log: undefined }, null, 2)}</pre>
              </details>
            </Level>
          </>
        )}
      </div>
      {picking &&
        picker({
          title: t('cpulimit.app.pickerTitle'),
          exclude: [...apps.map((a) => a.exe), ...data.games.map((g) => g.exe)],
          onClose: () => setPicking(false),
          onPick: (name) => {
            setPicking(false)
            void save({ apps: [...apps, { exe: name, percent: CAP_DEFAULT }] })
          }
        })}
    </Card>
  )
}
