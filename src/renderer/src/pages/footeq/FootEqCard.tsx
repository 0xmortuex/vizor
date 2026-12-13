/**
 * footeq: Audio › App volumes › Game EQ. Basic: is Equalizer APO there (if not: what it is and its download
 * page), Connect / Disconnect, and the preset. Advanced: the custom preset's bands and "only on this device".
 * Debug: the config folder and whether Vizor's line is in config.txt.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { SlidersHorizontal, Trash2 } from 'lucide-react'
import {
  EQ_BAND_TYPES,
  EQ_CUSTOM_START,
  EQ_MAX_BANDS,
  EQ_PRESET_IDS,
  eqBandSchema,
  type EqBand,
  type EqBandType,
  type EqPresetId,
  type FootEqState
} from '../../../../shared/footeq'
import type { OutputDevicesState } from '../../../../shared/profiles'
import { errorMessage, invoke, on } from '../../api'
import { AsyncButton, Button, Card, Field, Notice } from '../../components/ui'
import { HelpLine, SettingRow, StatusChip } from '../../components/ds' // psound: HelpLine; planc: SettingRow
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import './footeq.css'

/** The Game EQ state, following the main process ('footeq:state'). */
export function useFootEq(): { state: FootEqState | null; error: string | null; set: (s: FootEqState) => void } {
  const [state, setState] = useState<FootEqState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('footeq:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    const off = on('footeq:state', setState)
    return () => {
      alive = false
      off()
    }
  }, [])
  return { state, error, set: setState }
}

const TYPE_KEY = { peak: 'footeq.custom.typePeak', lowshelf: 'footeq.custom.typeLowshelf', highshelf: 'footeq.custom.typeHighshelf' } as const

export function FootEqCard(): ReactNode {
  const { t } = useI18n()
  const { run } = useApp()
  const { state: s, error, set } = useFootEq()
  const apply = async (label: string, action: () => Promise<FootEqState>, ok?: string): Promise<void> => {
    const r = await run(label, action, ok)
    if (r) set(r)
  }
  const found = s?.eapo.status === 'found'
  const connected = s !== null && s.file.connected && s.includePresent === true
  const chip = !s ? null : s.eapo.status === 'missing' ? <StatusChip tone="off">{t('footeq.chip.missing')}</StatusChip> : connected ? <StatusChip tone="on">{t('footeq.chip.connected')}</StatusChip> : <StatusChip tone="off">{t('footeq.chip.notConnected')}</StatusChip>

  return (
    <Card title={t('footeq.title')} icon={SlidersHorizontal} actions={chip} searchId="audio.footeq">
      <div className="stack footeq">
        <div className="small muted footeq-p stack tight"><HelpLine text={t('footeq.intro')} /></div> {/* psound: text diet */}
        {s?.safeMode && <p className="small muted footeq-p">{t('footeq.safeMode')}</p>}
        {error && <Notice tone="warn">{error}</Notice>}
        {s?.loadError && (
          <Notice tone="danger" title={t('footeq.brokenTitle')}>
            <p>{s.loadError}</p>
            <AsyncButton size="small" onRun={() => apply(t('footeq.resetRun'), () => invoke('footeq:resetBroken'))}>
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
              <AsyncButton size="small" onRun={() => apply(t('footeq.checkRun'), () => invoke('footeq:refresh'))}>
                {t('footeq.check')}
              </AsyncButton>
            </div>
          </Notice>
        )}
        {s?.eapo.status === 'broken' && (
          <Notice tone="warn" title={t('footeq.broken.title')}>
            <p>{s.eapo.problem}</p>
            <AsyncButton size="small" onRun={() => apply(t('footeq.checkRun'), () => invoke('footeq:refresh'))}>
              {t('footeq.check')}
            </AsyncButton>
          </Notice>
        )}

        {s && found && (
          <>
            <DeviceLine s={s} />
            {s.configProblem !== null && <Notice tone="warn">{t('footeq.configProblem', { error: s.configProblem })}</Notice>}
            {s.file.connected && s.includePresent === false && (
              <Notice tone="warn" title={t('footeq.lineGone.title')}>
                {t('footeq.lineGone.body')}
              </Notice>
            )}
            <PresetPicker s={s} onPick={(id) => void apply(t('footeq.presetRun'), () => invoke('footeq:choose', id))} />
            {!connected && <div className="small muted footeq-p stack tight"><HelpLine text={t('footeq.connect.what')} /></div>}
            <div className="btn-row">
              {!connected ? (
                <AsyncButton variant="primary" disabled={s.loadError !== null} onRun={() => apply(t('footeq.connectRun'), () => invoke('footeq:connect'), t('footeq.connectDone'))}>
                  {t('footeq.connect')}
                </AsyncButton>
              ) : (
                <AsyncButton onRun={() => apply(t('footeq.disconnectRun'), () => invoke('footeq:disconnect'))}>{t('footeq.disconnect')}</AsyncButton>
              )}
              <AsyncButton variant="ghost" onRun={() => apply(t('footeq.checkRun'), () => invoke('footeq:refresh'))}>
                {t('footeq.check')}
              </AsyncButton>
            </div>
            {connected && <p className="small muted footeq-p">{t('footeq.disconnectNote')}</p>}
            <Level min="advanced">
              <CustomBands s={s} onSave={(bands) => apply(t('footeq.custom.saveRun'), () => invoke('footeq:update', { custom: bands }))} />
              <DeviceFilter s={s} onSave={(device) => void apply(t('footeq.device.saveRun'), () => invoke('footeq:update', { device }))} />
            </Level>
            <Level min="debug">
              <dl className="footeq-debug small">
                <dt>{t('footeq.debug.dir')}</dt>
                <dd className="mono">{s.eapo.configDir}</dd>
                <dt>{t('footeq.debug.line')}</dt>
                <dd>{t(s.includePresent === true ? 'footeq.debug.lineYes' : s.includePresent === false ? 'footeq.debug.lineNo' : 'footeq.debug.lineUnknown')}</dd>
              </dl>
            </Level>
          </>
        )}
      </div>
    </Card>
  )
}

function DeviceLine({ s }: { s: FootEqState }): ReactNode {
  const { t } = useI18n()
  const d = s.eapo.device
  const name = d.name ?? t('footeq.device.noName')
  if (d.status === 'yes') return <Notice tone="ok">{t('footeq.device.yes', { name })}</Notice>
  if (d.status === 'no') return <Notice tone="warn">{t('footeq.device.no', { name })}</Notice>
  return <Notice tone="info">{t('footeq.device.unknown', { why: d.why ?? '' })}</Notice>
}

function PresetPicker({ s, onPick }: { s: FootEqState; onPick: (id: EqPresetId) => void }): ReactNode {
  const { t, fmt } = useI18n()
  const id = 'footeq-preset'
  const connected = s.file.connected && s.includePresent === true
  return (
    <div className="footeq-preset">
      <Field label={t('footeq.preset')} htmlFor={id} hint={connected ? undefined : t('footeq.presetHintOff')}>
        <select id={id} className="input" value={s.file.active} disabled={s.loadError !== null} onChange={(e) => onPick(e.target.value as EqPresetId)}>
          {EQ_PRESET_IDS.map((p) => (
            <option key={p} value={p}>
              {t(`footeq.preset.${p}`)}
            </option>
          ))}
        </select>
      </Field>
      <p className="small footeq-p">{t(`footeq.desc.${s.file.active}`)}</p>
      <p className="small muted footeq-p">{s.preamp < 0 ? t('footeq.preamp', { db: fmt.number(-s.preamp, { maximumFractionDigits: 1 }) }) : t('footeq.preampNone')}</p>
      <div className="small muted footeq-p stack tight"><HelpLine text={t('footeq.generic')} /></div> {/* psound: text diet */}
    </div>
  )
}

interface Draft {
  type: EqBandType
  hz: string
  db: string
  q: string
}
const toDraft = (b: EqBand): Draft => ({ type: b.type, hz: String(b.hz), db: String(b.db), q: String(b.q) })
const fromDraft = (d: Draft): EqBand | null => {
  const r = eqBandSchema.safeParse({ type: d.type, hz: Number(d.hz), db: Number(d.db), q: Number(d.q) })
  return r.success ? r.data : null
}

function CustomBands({ s, onSave }: { s: FootEqState; onSave: (bands: EqBand[]) => Promise<void> }): ReactNode {
  const { t } = useI18n()
  const [rows, setRows] = useState<Draft[]>(() => s.file.custom.map(toDraft))
  const saved = JSON.stringify(s.file.custom.map(toDraft))
  useEffect(() => setRows(JSON.parse(saved) as Draft[]), [saved])
  const parsed = rows.map(fromDraft)
  const bad = parsed.findIndex((b) => b === null)
  const changed = JSON.stringify(rows) !== saved
  const patch = (i: number, p: Partial<Draft>): void => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))
  return (
    <div className="footeq-sub" data-search-id="audio.footeq.custom" role="group" aria-labelledby="footeq-custom-title">
      <h3 id="footeq-custom-title">{t('footeq.custom.title')}</h3>
      <p className="small muted footeq-p">{t('footeq.custom.desc', { max: EQ_MAX_BANDS })}</p>
      {rows.length === 0 && <p className="small muted footeq-p">{t('footeq.custom.none')}</p>}
      {rows.length > 0 && (
        <div className="footeq-bands">
          <span className="label">{t('footeq.custom.type')}</span>
          <span className="label">{t('footeq.custom.hz')}</span>
          <span className="label">{t('footeq.custom.db')}</span>
          <span className="label">{t('footeq.custom.q')}</span>
          <span />
          {rows.map((r, i) => {
            const n = i + 1
            return (
              <div className="footeq-band" key={i} role="group" aria-label={t('footeq.custom.band', { n })}>
                <select className="input" aria-label={`${t('footeq.custom.band', { n })}: ${t('footeq.custom.type')}`} value={r.type} onChange={(e) => patch(i, { type: e.target.value as EqBandType })}>
                  {EQ_BAND_TYPES.map((ty) => (
                    <option key={ty} value={ty}>
                      {t(TYPE_KEY[ty])}
                    </option>
                  ))}
                </select>
                <input className="input" type="number" min={20} max={20000} step={1} aria-label={`${t('footeq.custom.band', { n })}: ${t('footeq.custom.hz')}`} value={r.hz} onChange={(e) => patch(i, { hz: e.target.value })} />
                <input className="input" type="number" min={-12} max={12} step={0.5} aria-label={`${t('footeq.custom.band', { n })}: ${t('footeq.custom.db')}`} value={r.db} onChange={(e) => patch(i, { db: e.target.value })} />
                <input className="input" type="number" min={0.3} max={10} step={0.1} aria-label={`${t('footeq.custom.band', { n })}: ${t('footeq.custom.q')}`} value={r.q} onChange={(e) => patch(i, { q: e.target.value })} />
                <Button size="small" variant="ghost" iconOnly icon={Trash2} aria-label={t('footeq.custom.remove', { n })} onClick={() => setRows(rows.filter((_, j) => j !== i))} />
              </div>
            )
          })}
        </div>
      )}
      {bad >= 0 && <Notice tone="warn">{t('footeq.custom.invalid', { n: bad + 1 })}</Notice>}
      <div className="btn-row">
        <Button size="small" disabled={rows.length >= EQ_MAX_BANDS} onClick={() => setRows([...rows, { type: 'peak', hz: '1000', db: '0', q: '1' }])}>
          {t('footeq.custom.add')}
        </Button>
        <Button size="small" variant="ghost" onClick={() => setRows(EQ_CUSTOM_START.map(toDraft))}>
          {t('footeq.custom.reset')}
        </Button>
        <AsyncButton size="small" variant="primary" disabled={!changed || bad >= 0 || s.loadError !== null} onRun={() => onSave(parsed.filter((b): b is EqBand => b !== null))}>
          {t('footeq.custom.save')}
        </AsyncButton>
      </div>
    </div>
  )
}

function DeviceFilter({ s, onSave }: { s: FootEqState; onSave: (device: { id: string; name: string } | null) => void }): ReactNode {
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
  const id = 'footeq-device'
  return (
    <div className="footeq-sub">
      <Field label={t('footeq.device.title')} htmlFor={id} hint={problem ?? t('footeq.device.desc')} searchId="audio.footeq.device">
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

/** "Game EQ" in a game's profile ("When I play this game"). */
export function GameEqField({ id, preset, disabled, save }: { id: string; preset: EqPresetId | null; disabled: boolean; save: (preset: EqPresetId | null) => void }): ReactNode {
  const { t } = useI18n()
  const { state } = useFootEq()
  const ready = state !== null && state.file.connected && state.includePresent === true
  const notConnected = preset !== null && state !== null && !ready
  const hint = notConnected ? t('footeq.profile.notConnected') : t('footeq.profile.hint')
  return (
    // planc: a row of "When I play this game" (in its fold; a chosen EQ that is not connected opens the fold)
    <SettingRow icon={SlidersHorizontal} tint="sound" title={t('profiles.kind.eq')} help={hint} tone={notConnected ? 'warn' : undefined} searchId="games.profile.eq">
      <select id={id} className="input" aria-label={t('profiles.kind.eq')} value={preset ?? ''} disabled={disabled} onChange={(e) => save(e.target.value === '' ? null : (e.target.value as EqPresetId))}>
        <option value="">{t('profiles.ui.keep')}</option>
        {EQ_PRESET_IDS.map((p) => (
          <option key={p} value={p}>
            {t(`footeq.preset.${p}`)}
          </option>
        ))}
      </select>
    </SettingRow>
  )
}
