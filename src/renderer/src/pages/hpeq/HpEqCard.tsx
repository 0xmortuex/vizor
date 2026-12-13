/**
 * hpeq: Audio › App volumes › Headphone EQ. Basic: search the model, pick it, turn it on, Compare. Advanced:
 * the curve, the filters, the preamp, the model list date and "only on this device". Debug: the paths and the
 * raw files. Without Equalizer APO it shows the same guidance as the Game EQ.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Headphones } from 'lucide-react'
import { hpCurve, type HpEqState, type HpModel, type HpProfile, type HpSearchResult } from '../../../../shared/hpeq'
import type { OutputDevicesState } from '../../../../shared/profiles'
import { errorMessage, invoke, on } from '../../api'
import { AsyncButton, Button, Card, Field, Notice, SwitchRow } from '../../components/ui'
import { HelpLine, StatusChip } from '../../components/ds' // psound: HelpLine
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { useFootEq } from '../footeq/FootEqCard'
import './hpeq.css'

function useHpEq(): { state: HpEqState | null; error: string | null; set: (s: HpEqState) => void } {
  const [state, setState] = useState<HpEqState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('hpeq:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    const off = on('hpeq:state', setState)
    return () => {
      alive = false
      off()
    }
  }, [])
  return { state, error, set: setState }
}

export function HpEqCard(): ReactNode {
  const { t, fmt } = useI18n()
  const { run } = useApp()
  const { state: s, error, set } = useHpEq()
  const foot = useFootEq().state
  const apply = async (label: string, action: () => Promise<HpEqState>, ok?: string): Promise<void> => {
    const r = await run(label, action, ok)
    if (r) set(r)
  }
  const found = s?.eapo.status === 'found'
  const on = s !== null && s.file.enabled && s.includePresent === true
  const chip = !s ? null : s.eapo.status === 'missing' ? (
    <StatusChip tone="off">{t('footeq.chip.missing')}</StatusChip>
  ) : s.comparing ? (
    <StatusChip tone="warn">{t('hpeq.chip.comparing')}</StatusChip>
  ) : (
    <StatusChip tone={on ? 'on' : 'off'}>{t(on ? 'hpeq.chip.on' : 'hpeq.chip.off')}</StatusChip>
  )
  const db = (n: number): string => fmt.number(n, { maximumFractionDigits: 1 })
  const footPre = foot !== null && foot.file.connected && foot.includePresent === true ? foot.preamp : null

  return (
    <Card title={t('hpeq.title')} icon={Headphones} actions={chip} searchId="audio.hpeq">
      <div className="stack hpeq">
        <div className="small muted hpeq-p stack tight"><HelpLine text={t('hpeq.intro')} /></div> {/* psound: text diet */}
        <p className="small muted hpeq-p">
          {t('hpeq.credit')}{' '}
          <Button size="small" variant="ghost" onClick={() => void run(t('hpeq.creditRun'), () => invoke('hpeq:openSource'))}>
            {t('hpeq.creditLink')}
          </Button>
        </p>
        {s?.safeMode && <p className="small muted hpeq-p">{t('hpeq.safeMode')}</p>}
        {error && <Notice tone="warn">{error}</Notice>}
        {s?.loadError && (
          <Notice tone="danger" title={t('hpeq.brokenTitle')}>
            <p>{s.loadError}</p>
            <AsyncButton size="small" onRun={() => apply(t('footeq.resetRun'), () => invoke('hpeq:resetBroken'))}>
              {t('footeq.reset')}
            </AsyncButton>
          </Notice>
        )}

        {s?.eapo.status === 'missing' && (
          <Notice tone="info" title={t('footeq.missing.title')}>
            <p>{t('footeq.missing.body')}</p>
            <p>{t('footeq.missing.after')}</p>
            <div className="btn-row">
              <AsyncButton size="small" variant="primary" onRun={() => run(t('footeq.openDownloadRun'), () => invoke('footeq:openDownload'))}>
                {t('footeq.openDownload')}
              </AsyncButton>
              <AsyncButton size="small" onRun={() => apply(t('footeq.checkRun'), () => invoke('hpeq:refresh'))}>
                {t('footeq.check')}
              </AsyncButton>
            </div>
          </Notice>
        )}
        {s?.eapo.status === 'broken' && (
          <Notice tone="warn" title={t('footeq.broken.title')}>
            <p>{s.eapo.problem}</p>
            <AsyncButton size="small" onRun={() => apply(t('footeq.checkRun'), () => invoke('hpeq:refresh'))}>
              {t('footeq.check')}
            </AsyncButton>
          </Notice>
        )}

        {s && (
          <>
            <ModelSearch s={s} onChoose={(m) => apply(t('hpeq.chooseRun'), () => invoke('hpeq:choose', m), t('hpeq.chooseDone'))} onRefreshList={() => apply(t('hpeq.refreshListRun'), () => invoke('hpeq:refreshIndex'))} />
            <p className="small hpeq-p" aria-live="polite">
              {s.file.model ? <strong>{t('hpeq.chosen', { name: s.file.model.name, source: s.file.model.source })}</strong> : <span className="muted">{t('hpeq.noneChosen')}</span>}
            </p>
          </>
        )}

        {s && found && (
          <>
            {s.configProblem !== null && <Notice tone="warn">{t('footeq.configProblem', { error: s.configProblem })}</Notice>}
            {s.file.enabled && s.includePresent === false && (
              <Notice tone="warn" title={t('hpeq.lineGone.title')}>
                {t('hpeq.lineGone.body')}
              </Notice>
            )}
            <SwitchRow
              title={t('hpeq.toggle')}
              desc={s.file.model ? t('hpeq.toggleDesc') : t('hpeq.needModel')}
              checked={s.file.enabled}
              disabled={s.loadError !== null || (!s.file.enabled && s.file.model === null)}
              onChange={(v) => void apply(t(v ? 'hpeq.onRun' : 'hpeq.offRun'), () => invoke('hpeq:setEnabled', v))}
            />
            {on && (
              <div className="hpeq-compare">
                <Button aria-pressed={s.comparing} variant={s.comparing ? 'primary' : 'default'} onClick={() => void apply(t('hpeq.compareRun'), () => invoke('hpeq:compare', !s.comparing))}>
                  {s.comparing ? t('hpeq.compareOn') : t('hpeq.compare')}
                </Button>
                <p className="small muted hpeq-p">{s.comparing ? t('hpeq.comparing') : t('hpeq.compareHint')}</p>
              </div>
            )}
            {s.preamp !== null && (
              <p className="small muted hpeq-p">
                {t('hpeq.preamp', { db: db(-s.preamp) })}
                {footPre !== null && footPre < 0 && <> {t('hpeq.total', { db: db(s.preamp + footPre), hp: db(s.preamp), foot: db(footPre) })}</>}
              </p>
            )}
            <Level min="advanced">
              {s.file.model && s.file.profile && <Detail s={s} model={s.file.model} profile={s.file.profile} />}
              <ListDate s={s} onRefresh={() => apply(t('hpeq.refreshListRun'), () => invoke('hpeq:refreshIndex'))} />
              <DeviceFilter s={s} onSave={(device) => void apply(t('hpeq.device.saveRun'), () => invoke('hpeq:setDevice', device))} />
            </Level>
          </>
        )}
        {s && (
          <Level min="debug">
            <DebugInfo s={s} />
          </Level>
        )}
      </div>
    </Card>
  )
}

function ModelSearch({ s, onChoose, onRefreshList }: { s: HpEqState; onChoose: (m: HpModel) => Promise<void>; onRefreshList: () => Promise<void> }): ReactNode {
  const { t, fmt } = useI18n()
  const id = useId()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<HpSearchResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const seq = useRef(0)
  useEffect(() => {
    const q = query.trim()
    const n = ++seq.current
    if (q.length < 2) {
      setFound(null)
      setProblem(null)
      setBusy(false)
      return
    }
    setBusy(true)
    const timer = setTimeout(() => {
      invoke('hpeq:search', q).then(
        (r) => {
          if (n !== seq.current) return
          setFound(r)
          setProblem(null)
          setBusy(false)
        },
        (err: unknown) => {
          if (n !== seq.current) return
          setFound(null)
          setProblem(errorMessage(err))
          setBusy(false)
        }
      )
    }, 300)
    return () => clearTimeout(timer)
  }, [query])
  const chosen = s.file.model
  return (
    <div className="hpeq-search">
      <Field label={t('hpeq.search')} htmlFor={id} hint={t('hpeq.searchHint')}>
        <input id={id} className="input" type="search" autoComplete="off" spellCheck={false} placeholder={t('hpeq.searchPlaceholder')} value={query} maxLength={200} disabled={s.loadError !== null} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      {busy && <p className="small muted hpeq-p">{t('hpeq.searching')}</p>}
      {problem && (
        <Notice tone="warn">
          <p>{problem}</p>
          <AsyncButton size="small" onRun={onRefreshList}>
            {t('hpeq.refreshList')}
          </AsyncButton>
        </Notice>
      )}
      {found && !busy && found.total === 0 && <p className="small muted hpeq-p">{t('hpeq.noResults', { query: query.trim() })}</p>}
      {found && !busy && found.total > 0 && (
        <>
          <p className="small muted hpeq-p">{t('hpeq.results', { shown: fmt.number(found.results.length), total: fmt.number(found.total) })}</p>
          <ul className="hpeq-results" aria-label={t('hpeq.resultsLabel')}>
            {found.results.map((m) => {
              const isChosen = chosen !== null && chosen.path === m.path && chosen.name === m.name && chosen.source === m.source
              return (
                <li key={`${m.source}/${m.path}`}>
                  <AsyncButton size="small" variant={isChosen ? 'primary' : 'ghost'} aria-label={t('hpeq.pick', { name: m.name, source: m.source })} aria-current={isChosen ? 'true' : undefined} onRun={() => onChoose(m)}>
                    <span className="hpeq-name">{m.name}</span>
                    <span className="hpeq-by">{m.rig ? t('hpeq.byOn', { source: m.source, rig: m.rig }) : t('hpeq.by', { source: m.source })}</span>
                  </AsyncButton>
                </li>
              )
            })}
          </ul>
          <p className="small muted hpeq-p">{t('hpeq.sourceNote')}</p>
        </>
      )}
    </div>
  )
}

const W = 560
const H = 160
const RANGE = 15

function Curve({ name, profile }: { name: string; profile: HpProfile }): ReactNode {
  const { t } = useI18n()
  const pts = hpCurve(profile)
  const x = (i: number): number => (i / (pts.length - 1)) * W
  const y = (db: number): number => H / 2 - (Math.max(-RANGE, Math.min(RANGE, db)) / RANGE) * (H / 2 - 6)
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.db).toFixed(1)}`).join(' ')
  const grid = [100, 1000, 10000].map((hz) => (Math.log10(hz / 20) / 3) * W)
  return (
    <svg className="hpeq-curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('hpeq.detail.curve', { name })} preserveAspectRatio="none">
      {grid.map((gx) => (
        <line key={gx} x1={gx} x2={gx} y1={0} y2={H} className="hpeq-grid" />
      ))}
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="hpeq-zero" />
      <path d={d} className="hpeq-line" />
    </svg>
  )
}

function Detail({ s, model, profile }: { s: HpEqState; model: HpModel; profile: HpProfile }): ReactNode {
  const { t, fmt } = useI18n()
  const n = (v: number, d = 1): string => fmt.number(v, { maximumFractionDigits: d })
  return (
    <div className="hpeq-sub" data-search-id="audio.hpeq.detail" role="group" aria-labelledby="hpeq-detail-title">
      <h3 id="hpeq-detail-title">{t('hpeq.detail.title')}</h3>
      <Curve name={model.name} profile={profile} />
      <div className="hpeq-axis small muted" aria-hidden="true">
        <span>20 Hz</span>
        <span>100 Hz</span>
        <span>1 kHz</span>
        <span>10 kHz</span>
        <span>20 kHz</span>
      </div>
      <p className="small muted hpeq-p">{t('hpeq.detail.preampFile', { db: n(profile.preamp), used: n(s.preamp ?? 0) })}</p>
      {s.file.profileFetchedAt && <p className="small muted hpeq-p">{t('hpeq.detail.fetched', { date: fmt.date(new Date(s.file.profileFetchedAt), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</p>}
      <table className="hpeq-table small">
        <caption className="sr-only">{t('hpeq.detail.filters')}</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">{t('hpeq.detail.type')}</th>
            <th scope="col">{t('hpeq.detail.hz')}</th>
            <th scope="col">{t('hpeq.detail.db')}</th>
            <th scope="col">{t('hpeq.detail.q')}</th>
          </tr>
        </thead>
        <tbody>
          {profile.filters.map((f, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{t(`hpeq.type.${f.type}`)}</td>
              <td className="num">{n(f.hz, 0)}</td>
              <td className="num">{n(f.db, 1)}</td>
              <td className="num">{n(f.q, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ListDate({ s, onRefresh }: { s: HpEqState; onRefresh: () => Promise<void> }): ReactNode {
  const { t, fmt } = useI18n()
  const at = s.file.indexFetchedAt
  return (
    <div className="hpeq-row">
      <p className="small muted hpeq-p">{at ? t('hpeq.detail.list', { date: fmt.date(new Date(at), { year: 'numeric', month: 'short', day: 'numeric' }) }) : t('hpeq.detail.listNever')}</p>
      <AsyncButton size="small" variant="ghost" disabled={s.loadError !== null} onRun={onRefresh}>
        {t('hpeq.refreshList')}
      </AsyncButton>
    </div>
  )
}

function DeviceFilter({ s, onSave }: { s: HpEqState; onSave: (device: { id: string; name: string } | null) => void }): ReactNode {
  const { t } = useI18n()
  const [list, setList] = useState<OutputDevicesState | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('profiles:outputDevices').then(
      (r) => alive && setList(r),
      (err: unknown) => alive && setReadError(errorMessage(err))
    )
    return () => {
      alive = false
    }
  }, [])
  const devices = list?.devices ?? []
  const chosen = s.file.device
  const missing = chosen !== null && list !== null && !devices.some((d) => d.id === chosen.id)
  const problem = readError ?? list?.problem ?? null
  const id = 'hpeq-device'
  return (
    <div className="hpeq-sub">
      <Field label={t('hpeq.device.title')} htmlFor={id} hint={problem ?? t('hpeq.device.desc')} searchId="audio.hpeq.device">
        <select
          id={id}
          className="input"
          value={chosen?.id ?? ''}
          disabled={s.loadError !== null}
          onChange={(e) => {
            const d = devices.find((x) => x.id === e.target.value)
            onSave(e.target.value === '' ? null : d ? { id: d.id, name: d.name.slice(0, 120) } : chosen)
          }}
        >
          <option value="">{t('footeq.device.all')}</option>
          {devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
          {chosen !== null && (missing || list === null) && <option value={chosen.id}>{missing ? t('footeq.device.missing', { name: chosen.name }) : chosen.name}</option>}
        </select>
      </Field>
    </div>
  )
}

function DebugInfo({ s }: { s: HpEqState }): ReactNode {
  const { t } = useI18n()
  const none = t('hpeq.debug.none')
  return (
    <div className="hpeq-sub">
      <dl className="hpeq-debug small">
        <dt>{t('hpeq.debug.cache')}</dt>
        <dd className="mono">{s.paths.cacheDir}</dd>
        <dt>{t('hpeq.debug.index')}</dt>
        <dd className="mono">{s.paths.indexFile}</dd>
        <dt>{t('hpeq.debug.profile')}</dt>
        <dd className="mono">{s.paths.profileFile ?? none}</dd>
        <dt>{t('hpeq.debug.eapo')}</dt>
        <dd className="mono">{s.paths.eapoFile ?? none}</dd>
        <dt>{t('hpeq.debug.line')}</dt>
        <dd>{t(s.includePresent === true ? 'footeq.debug.lineYes' : s.includePresent === false ? 'footeq.debug.lineNo' : 'footeq.debug.lineUnknown')}</dd>
      </dl>
      <p className="small muted hpeq-p">{t('hpeq.debug.raw')}</p>
      <pre className="hpeq-raw mono small">{s.rawProfile ?? none}</pre>
      <p className="small muted hpeq-p">{t('hpeq.debug.written')}</p>
      <pre className="hpeq-raw mono small">{s.written === null || s.written === '' ? none : s.written}</pre>
    </div>
  )
}
