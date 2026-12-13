/**
 * limiter: the loudness spike limiter and the max volume cap, on the Audio page's App volumes tab.
 * Basic: the switch, one strength slider, what it does now and its honest limitation.
 * Advanced: which apps, threshold, release time, the apps turned down now, the max volume cap.
 * Debug: the raw snapshot. The main process does every change (src/main/limiter/).
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Ear, Gauge } from 'lucide-react'
import {
  LIMITER_CAP_MAX,
  LIMITER_CAP_MIN,
  LIMITER_REDUCTION_MAX,
  LIMITER_REDUCTION_MIN,
  LIMITER_RELEASE_MAX,
  LIMITER_RELEASE_MIN,
  LIMITER_THRESHOLD_MAX,
  LIMITER_THRESHOLD_MIN,
  type LimiterSettingsPatch,
  type LimiterSnapshot
} from '../../../../shared/limiter'
import type { Translate } from '../../../../shared/i18n'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Card, CheckRow, Notice, Segmented, Spinner, Switch, SwitchRow } from '../../components/ui'
import { Rows, SettingRow, StatusChip } from '../../components/ds' // psound: Rows, SettingRow
import { Level } from '../../levels'
import { useI18n } from '../../i18n'
import './limiter.css'
import { Slider } from '../../components/controls'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

/** A slider that saves when it is let go (not 20 times while it is dragged). */
function CommitSlider({ label, value, min, max, step = 1, valueText, onCommit, searchId, ends }: { label: string; value: number; min: number; max: number; step?: number; valueText: (v: number) => string; onCommit: (v: number) => void; searchId: string; ends?: [string, string] }): ReactNode {
  const id = useId()
  const [v, setV] = useState(value)
  const dragging = useRef(false)
  useEffect(() => {
    if (!dragging.current) setV(value)
  }, [value])
  const commit = (): void => {
    dragging.current = false
    if (v !== value) onCommit(v)
  }
  return (
    <div className="limiter-slider" data-search-id={searchId}>
      <label htmlFor={id} className="limiter-slider-label">
        <span>{label}</span>
        <span className="limiter-slider-value mono">{valueText(v)}</span>
      </label>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={v}
        aria-valuetext={valueText(v)}
        onPointerDown={() => {
          dragging.current = true
        }}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={() => {
          if (dragging.current) commit()
        }}
      />
      {ends && (
        <div className="limiter-slider-ends small faint" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  )
}

function stateLine(t: Translate, snap: LimiterSnapshot): { tone: 'on' | 'off' | 'warn' | 'info'; text: string } {
  if (!snap.settings.enabled) return { tone: 'off', text: t('limiter.state.off') }
  if (snap.problem) return { tone: 'warn', text: t('limiter.state.problem') }
  const down = snap.apps.filter((a) => a.limited && a.reductionDb > 0)
  if (down.length > 0) return { tone: 'info', text: t('limiter.state.reducing', { app: down[0]?.name ?? '', db: down[0]?.reductionDb ?? 0 }) }
  if (snap.settings.apps === 'chosen' && snap.settings.chosen.length === 0) return { tone: 'warn', text: t('limiter.state.noneChosen') }
  return { tone: 'on', text: snap.settings.apps === 'all' ? t('limiter.state.watchingAll') : t('limiter.state.watchingChosen', { count: snap.settings.chosen.length }) }
}

export function LimiterCard({ run }: { run: Run }): ReactNode {
  const { t, fmt } = useI18n()
  const [snap, setSnap] = useState<LimiterSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)

  const reload = useCallback(async (): Promise<void> => {
    if (busy.current) return
    busy.current = true
    try {
      setSnap(await invoke('limiter:get'))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      busy.current = false
    }
  }, [])

  const live = snap?.running === true
  useEffect(() => {
    void reload()
    // While it runs, the "turned down now" line follows the sound; otherwise a slow refresh is enough.
    const timer = setInterval(() => void reload(), live ? 700 : 4000)
    return () => clearInterval(timer)
  }, [reload, live])

  const save = (patch: LimiterSettingsPatch): void => {
    void run(t('limiter.card.run'), () => invoke('limiter:set', patch)).then((s) => {
      if (s) setSnap(s)
      else void reload()
    })
  }

  const s = snap?.settings
  const db = (v: number): string => t('limiter.db', { db: fmt.number(v) })
  const chosenSet = new Set(s?.chosen ?? [])
  const pickable = snap ? [...new Map([...snap.apps.map((a) => [a.exe, a.name] as const), ...(s?.chosen ?? []).filter((e) => !snap.apps.some((a) => a.exe === e)).map((e) => [e, e] as const)]).entries()] : []

  return (
    <Card title={t('limiter.card.title')} icon={Ear} searchId="limiter.card" className="limiter-card">
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {!snap && !error && <Spinner label={t('limiter.card.loading')} />}
        {snap?.loadError && (
          <Notice tone="danger" title={t('limiter.broken.title', { error: snap.loadError })}>
            <AsyncButton size="small" onRun={() => run(t('limiter.broken.resetRun'), () => invoke('limiter:resetBroken')).then((x) => x && setSnap(x))}>
              {t('limiter.broken.reset')}
            </AsyncButton>
          </Notice>
        )}
        {snap && s && (
          <>
            {/* psound: the text diet: one line, the rest behind More */}
            <Rows>
              <SettingRow searchId="limiter.switch" title={t('limiter.card.switch')} help={t('limiter.card.desc')}>
                <Switch label={t('limiter.card.switch')} checked={s.enabled} onChange={(v) => save({ enabled: v })} />
              </SettingRow>
            </Rows>
            <div className="limiter-state" role="status">
              <StatusChip tone={stateLine(t, snap).tone}>{s.enabled ? t('ui.ds.on') : t('ui.ds.off')}</StatusChip>
              <span className="small">{stateLine(t, snap).text}</span>
            </div>
            {snap.problem && <Notice tone="warn">{snap.problem}</Notice>}
            {snap.note && <Notice tone="info">{snap.note}</Notice>}
            {snap.safeMode && <p className="small muted limiter-p">{t('limiter.card.safeMode')}</p>}
            <CommitSlider
              searchId="limiter.strength"
              label={t('limiter.strength.label')}
              value={s.reductionDb}
              min={LIMITER_REDUCTION_MIN}
              max={LIMITER_REDUCTION_MAX}
              valueText={(v) => t('limiter.strength.value', { db: fmt.number(v) })}
              ends={[t('limiter.strength.gentle'), t('limiter.strength.strong')]}
              onCommit={(v) => save({ reductionDb: v })}
            />
            <p className="small muted limiter-p">{t('limiter.card.honest')}</p>

            <Level min="advanced">
              <div className="limiter-adv stack">
                <div data-search-id="limiter.apps">
                  <Segmented<'all' | 'chosen'>
                    label={t('limiter.apps.label')}
                    value={s.apps}
                    onChange={(v) => save({ apps: v })}
                    options={[
                      { value: 'all', label: t('limiter.apps.all') },
                      { value: 'chosen', label: t('limiter.apps.chosen') }
                    ]}
                  />
                  {s.apps === 'chosen' && (
                    <fieldset className="limiter-apps">
                      <legend className="small">{t('limiter.apps.pick')}</legend>
                      {pickable.length === 0 ? (
                        <p className="small muted limiter-p">{snap.running ? t('limiter.apps.none') : t('limiter.apps.turnOn')}</p>
                      ) : (
                        pickable.map(([exe, name]) => (
                          <CheckRow key={exe} label={name} desc={exe} checked={chosenSet.has(exe)} onChange={(v) => save({ chosen: v ? [...(s.chosen), exe] : s.chosen.filter((x) => x !== exe) })} />
                        ))
                      )}
                    </fieldset>
                  )}
                </div>
                <CommitSlider
                  searchId="limiter.threshold"
                  label={t('limiter.threshold.label')}
                  value={s.thresholdDb}
                  min={LIMITER_THRESHOLD_MIN}
                  max={LIMITER_THRESHOLD_MAX}
                  valueText={(v) => t('limiter.threshold.value', { db: fmt.number(v) })}
                  ends={[t('limiter.threshold.early'), t('limiter.threshold.late')]}
                  onCommit={(v) => save({ thresholdDb: v })}
                />
                <CommitSlider
                  searchId="limiter.release"
                  label={t('limiter.release.label')}
                  value={s.releaseMs}
                  min={LIMITER_RELEASE_MIN}
                  max={LIMITER_RELEASE_MAX}
                  step={100}
                  valueText={(v) => t('limiter.release.value', { s: fmt.number(v / 1000) })}
                  onCommit={(v) => save({ releaseMs: v })}
                />
                {s.enabled && (
                  <div className="limiter-now" data-search-id="limiter.now">
                    <h4>{t('limiter.now.title')}</h4>
                    {snap.apps.filter((a) => a.limited).length === 0 ? (
                      <p className="small muted limiter-p">{t('limiter.now.empty')}</p>
                    ) : (
                      <table className="limiter-table small">
                        <thead>
                          <tr>
                            <th scope="col">{t('limiter.now.app')}</th>
                            <th scope="col">{t('limiter.now.level')}</th>
                            <th scope="col">{t('limiter.now.peak')}</th>
                            <th scope="col">{t('limiter.now.down')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snap.apps
                            .filter((a) => a.limited)
                            .map((a) => (
                              <tr key={a.exe}>
                                <td>{a.name}</td>
                                <td className="mono">{fmt.percent(a.basePercent)}</td>
                                <td className="mono">{a.peakDb === null ? t('limiter.now.silent') : db(a.peakDb)}</td>
                                <td className="mono">{a.reductionDb > 0 ? db(-a.reductionDb) : '-'}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                <div className="limiter-cap" data-search-id="limiter.cap">
                  <SwitchRow title={t('limiter.cap.switch')} desc={t('limiter.cap.desc')} checked={s.capEnabled} onChange={(v) => save({ capEnabled: v })} />
                  <CommitSlider
                    searchId="limiter.capLevel"
                    label={t('limiter.cap.label')}
                    value={s.capPercent}
                    min={LIMITER_CAP_MIN}
                    max={LIMITER_CAP_MAX}
                    valueText={(v) => fmt.percent(v)}
                    onCommit={(v) => save({ capPercent: v })}
                  />
                  <p className="small muted limiter-p">
                    <Gauge size={14} aria-hidden="true" className="limiter-inline-icon" />
                    {snap.masterPercent === null ? t('limiter.cap.masterUnknown') : t('limiter.cap.master', { percent: fmt.percent(snap.masterPercent) })}
                    {snap.cap && ` ${t('limiter.cap.held', { user: fmt.percent(snap.cap.userPercent) })}`}
                  </p>
                </div>
              </div>
            </Level>
            <Level min="debug">
              <details className="limiter-debug">
                <summary className="small">{t('limiter.debug.raw')}</summary>
                <pre className="mono small limiter-raw">{JSON.stringify(snap, null, 2)}</pre>
              </details>
            </Level>
          </>
        )}
      </div>
    </Card>
  )
}
