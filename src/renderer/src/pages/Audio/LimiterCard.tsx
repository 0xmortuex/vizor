/**
 * limiter: the loudness spike limiter and the max volume cap, the Audio page's Limiter view (its own section).
 * Basic: the switch, one strength slider, what it does now and its honest limitation.
 * Advanced (in the section's fold): which apps, threshold, release time, the max volume cap; under the section,
 * the apps turned down now. Debug: the raw snapshot. The main process does every change (src/main/limiter/).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Gauge } from 'lucide-react'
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
import { AsyncButton, Card, CheckRow, Notice, Segmented, Spinner, Switch } from '../../components/ui'
import { Fold, Rows, Section, SettingRow, StatusChip } from '../../components/ds' // psound: Rows, SettingRow; planc step 4: Fold, Section
import type { DetailLevel } from '../../../../shared/levels'
import { Level } from '../../levels'
import { useI18n } from '../../i18n'
import './limiter.css'
import { Slider } from '../../components/controls'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

/** A slider that saves when it is let go (not 20 times while it is dragged). planc step 4: a setting row, the value as its line. */
function CommitSlider({ label, value, min, max, step = 1, valueText, onCommit, searchId, ends, level, help, extra }: { label: string; value: number; min: number; max: number; step?: number; valueText: (v: number) => string; onCommit: (v: number) => void; searchId: string; ends?: [string, string]; level?: DetailLevel; help?: string; extra?: ReactNode }): ReactNode {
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
    <SettingRow title={label} desc={valueText(v)} help={help} min={level} searchId={searchId} extra={extra}>
      <div className="limiter-range">
        <Slider
          aria-label={label}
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
    </SettingRow>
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

  const line = snap ? stateLine(t, snap) : null
  return (
    <>
      {/* planc step 4: the switch and the strength as rows, the Advanced tuning in one fold at the section's end */}
      <Section title={t('limiter.card.title')} searchId="limiter.card">
        {Boolean(error || !snap || snap.loadError || snap.problem || snap.note || snap.safeMode) && (
          <div className="lyt-stack">
            {error && <Notice tone="danger">{error}</Notice>}
            {!snap && !error && <Spinner label={t('limiter.card.loading')} />}
            {snap?.loadError && (
              <Notice tone="danger" title={t('limiter.broken.title', { error: snap.loadError })}>
                <AsyncButton size="small" onRun={() => run(t('limiter.broken.resetRun'), () => invoke('limiter:resetBroken')).then((x) => x && setSnap(x))}>
                  {t('limiter.broken.reset')}
                </AsyncButton>
              </Notice>
            )}
            {snap && s && snap.problem && <Notice tone="warn">{snap.problem}</Notice>}
            {snap && s && snap.note && <Notice tone="info">{snap.note}</Notice>}
            {snap && s && snap.safeMode && <p className="small muted limiter-p">{t('limiter.card.safeMode')}</p>}
          </div>
        )}
        {snap && s && line && (
          <>
            <Card className="limiter-card">
              {/* psound: the text diet: one line, the rest behind More */}
              <Rows>
                <SettingRow searchId="limiter.switch" title={t('limiter.card.switch')} desc={<span role="status">{line.text}</span>} help={t('limiter.card.desc')}>
                  <StatusChip tone={line.tone}>{s.enabled ? t('ui.ds.on') : t('ui.ds.off')}</StatusChip>
                  <Switch label={t('limiter.card.switch')} checked={s.enabled} onChange={(v) => save({ enabled: v })} />
                </SettingRow>
                <CommitSlider
                  searchId="limiter.strength"
                  label={t('limiter.strength.label')}
                  value={s.reductionDb}
                  min={LIMITER_REDUCTION_MIN}
                  max={LIMITER_REDUCTION_MAX}
                  valueText={(v) => t('limiter.strength.value', { db: fmt.number(v) })}
                  ends={[t('limiter.strength.gentle'), t('limiter.strength.strong')]}
                  help={t('limiter.card.honest')}
                  onCommit={(v) => save({ reductionDb: v })}
                />
              </Rows>
            </Card>
            {/* planc: "More options (n)": only SettingRows in here (the fold counts them); all Advanced, so Basic draws no fold */}
            <Fold id="audio.limiter">
              <SettingRow
                min="advanced"
                searchId="limiter.apps"
                title={t('limiter.apps.label')}
                extra={
                  s.apps === 'chosen' && (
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
                  )
                }
              >
                <Segmented<'all' | 'chosen'>
                  label={t('limiter.apps.label')}
                  value={s.apps}
                  onChange={(v) => save({ apps: v })}
                  options={[
                    { value: 'all', label: t('limiter.apps.all') },
                    { value: 'chosen', label: t('limiter.apps.chosen') }
                  ]}
                />
              </SettingRow>
              <CommitSlider
                level="advanced"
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
                level="advanced"
                searchId="limiter.release"
                label={t('limiter.release.label')}
                value={s.releaseMs}
                min={LIMITER_RELEASE_MIN}
                max={LIMITER_RELEASE_MAX}
                step={100}
                valueText={(v) => t('limiter.release.value', { s: fmt.number(v / 1000) })}
                onCommit={(v) => save({ releaseMs: v })}
              />
              <SettingRow min="advanced" searchId="limiter.cap" title={t('limiter.cap.switch')} help={t('limiter.cap.desc')}>
                <Switch label={t('limiter.cap.switch')} checked={s.capEnabled} onChange={(v) => save({ capEnabled: v })} />
              </SettingRow>
              <CommitSlider
                level="advanced"
                searchId="limiter.capLevel"
                label={t('limiter.cap.label')}
                value={s.capPercent}
                min={LIMITER_CAP_MIN}
                max={LIMITER_CAP_MAX}
                valueText={(v) => fmt.percent(v)}
                onCommit={(v) => save({ capPercent: v })}
                extra={
                  <p className="small muted limiter-p">
                    <Gauge size={14} aria-hidden="true" className="limiter-inline-icon" />
                    {snap.masterPercent === null ? t('limiter.cap.masterUnknown') : t('limiter.cap.master', { percent: fmt.percent(snap.masterPercent) })}
                    {snap.cap && ` ${t('limiter.cap.held', { user: fmt.percent(snap.cap.userPercent) })}`}
                  </p>
                }
              />
            </Fold>
          </>
        )}
      </Section>
      {snap && s && (
        <div className="lyt-stack">
          <Level min="advanced">
            {s.enabled && (
              <Card>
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
              </Card>
            )}
          </Level>
          <Level min="debug">
            <Card>
              <details className="limiter-debug">
                <summary className="small">{t('limiter.debug.raw')}</summary>
                <pre className="mono small limiter-raw">{JSON.stringify(snap, null, 2)}</pre>
              </details>
            </Card>
          </Level>
        </div>
      )}
    </>
  )
}
