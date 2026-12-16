/**
 * corepark: the CPU choice of "When I play this game".
 *  - Basic: one choice: Default (leave as it is) / Max performance / Balanced cool.
 *  - Advanced: each value (core parking, boost mode, energy preference, min/max processor state) for the
 *    charger (AC) and, on a PC with a battery, the battery (DC). "Leave as it is" shows the plan's value now.
 *  - Debug: the active plan's GUID, each setting's alias, GUID and raw AC/DC values, and a record left by a
 *    stopped run with "Put back now".
 * The panel saves the choice through `save` like its other choices (profiles:set).
 */
import { type ReactNode } from 'react'
import {
  BOOST_MODES,
  CORE_PARKING_PRESETS,
  CPU_PRESET_IDS,
  CPU_SETTING_KEYS,
  cpuFromPreset,
  EMPTY_CPU_VALUES,
  POWER_SIDES,
  SUB_PROCESSOR_GUID,
  type CoreParkState,
  type CpuSettingKey,
  type CpuSettingRow,
  type PowerSide,
  type ProfileCpu
} from '../../../shared/corepark'
import type { ProfileSettings } from '../../../shared/profiles'
import { invoke } from '../api'
import { useI18n, useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { useSnapshot } from './Boost2'
import { Cpu } from 'lucide-react'
import { SettingRow } from '../components/ds' // planc: rows
import { AsyncButton, Button, Notice } from '../components/ui'

const KEEP = ''

type Save = (patch: Partial<ProfileSettings>) => Promise<void>

/** Basic: Default / Max performance / Balanced cool (and "Custom" when Advanced set the values). */
export function CpuField({ id, profile, disabled, save }: { id: string; profile: ProfileSettings; disabled: boolean; save: Save }): ReactNode {
  const t = useT()
  const cpu = profile.cpu ?? null
  return (
    // planc: a row of "When I play this game" (in its fold)
    <SettingRow icon={Cpu} tint="performance" title={t('profiles.kind.cpu')} help={t('corepark.ui.hint')} searchId="games.profile.cpu">
      <select
        id={id}
        className="input"
        aria-label={t('profiles.kind.cpu')}
        value={cpu?.preset ?? KEEP}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value
          if (v === 'custom') return
          void save({ cpu: v === KEEP ? null : cpuFromPreset(v as (typeof CPU_PRESET_IDS)[number]) })
        }}
      >
        <option value={KEEP}>{t('corepark.ui.default')}</option>
        {CPU_PRESET_IDS.map((p) => (
          <option key={p} value={p}>
            {t(`corepark.preset.${p}`)}
          </option>
        ))}
        {cpu?.preset === 'custom' && <option value="custom">{t('corepark.ui.customOption')}</option>}
      </select>
    </SettingRow>
  )
}

/** The values a cell offers, besides "Leave as it is". The chosen value is always listed. */
function optionsFor(key: CpuSettingKey, chosen: number | null): number[] {
  const base = key === 'boostMode' ? BOOST_MODES.map((_, i) => i) : key === 'minCores' ? [CORE_PARKING_PRESETS.off, CORE_PARKING_PRESETS.aggressive] : Array.from({ length: 21 }, (_, i) => i * 5)
  return chosen !== null && !base.includes(chosen) ? [...base, chosen].sort((a, b) => a - b) : base
}

/** Advanced and Debug: the values per side, and the raw view. */
export function CpuDetails({ gameId, profile, disabled, save }: { gameId: string; profile: ProfileSettings; disabled: boolean; save: Save }): ReactNode {
  const t = useT()
  const { fmt } = useI18n()
  const { run } = useApp()
  const snap = useSnapshot<CoreParkState>(() => invoke('corepark:get'), 15000, `corepark-${gameId}`)
  const state = snap.value
  const cpu: ProfileCpu | null = profile.cpu ?? null
  const sides: PowerSide[] = state?.battery ? [...POWER_SIDES] : ['ac']
  const rowOf = (key: CpuSettingKey): CpuSettingRow | undefined => state?.rows.find((r) => r.key === key)

  const valueText = (key: CpuSettingKey, v: number): string => {
    if (key === 'boostMode') {
      const name = BOOST_MODES[v]
      return name ? t(`corepark.boost.${name}`) : String(v)
    }
    if (key === 'minCores') {
      if (v === CORE_PARKING_PRESETS.off) return t('corepark.parking.off')
      if (v === CORE_PARKING_PRESETS.aggressive) return t('corepark.parking.aggressive')
    }
    if (key === 'epp') return String(v)
    return t('corepark.value.percent', { value: v })
  }

  const setValue = (side: PowerSide, key: CpuSettingKey, raw: string): void => {
    const base: ProfileCpu = cpu ?? { preset: 'custom', ac: { ...EMPTY_CPU_VALUES }, dc: { ...EMPTY_CPU_VALUES } }
    const next: ProfileCpu = { ...base, preset: 'custom', [side]: { ...base[side], [key]: raw === KEEP ? null : Number(raw) } }
    const any = POWER_SIDES.some((s) => CPU_SETTING_KEYS.some((k) => next[s][k] !== null))
    void save({ cpu: any ? next : null })
  }

  const putBack = async (): Promise<void> => {
    const r = await run(t('corepark.debug.putBackAction'), () => invoke('corepark:putBack'))
    if (r) snap.set(r)
  }

  return (
    <div className="gp-cpu" data-search-id="games.profile.cpuValues">
      {/* planc: the title and line are the row's (GameProfilePanel) */}
      {snap.error && <Notice tone="warn">{snap.error}</Notice>}
      {state?.problem && <Notice tone="warn">{state.problem}</Notice>}
      {state?.safeMode && <p className="small muted gp-note">{t('corepark.ui.safeMode')}</p>}
      {state && !state.battery && <p className="small muted gp-note">{t('corepark.ui.noBattery')}</p>}
      <table className="gp-cpu-table">
        <caption className="sr-only">{t('corepark.ui.advTitle')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('corepark.ui.colSetting')}</th>
            {sides.map((s) => (
              <th key={s} scope="col">
                {t(s === 'ac' ? 'corepark.ui.colAc' : 'corepark.ui.colDc')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CPU_SETTING_KEYS.map((key) => {
            const row = rowOf(key)
            return (
              <tr key={key}>
                <th scope="row">
                  {t(`corepark.setting.${key}`)}
                  {key === 'epp' && <span className="hint gp-cpu-hint">{t('corepark.ui.eppHint')}</span>}
                </th>
                {sides.map((side) => {
                  const chosen = cpu ? cpu[side][key] : null
                  const now = row ? row[side] : null
                  const label = `${t(`corepark.setting.${key}`)}, ${t(side === 'ac' ? 'corepark.ui.colAc' : 'corepark.ui.colDc')}`
                  return (
                    <td key={side}>
                      <select className="input" aria-label={label} value={chosen === null ? KEEP : String(chosen)} disabled={disabled} onChange={(e) => setValue(side, key, e.target.value)}>
                        <option value={KEEP}>{now === null ? t('corepark.ui.leave') : `${t('corepark.ui.leave')} (${t('corepark.ui.planNow', { value: valueText(key, now) })})`}</option>
                        {optionsFor(key, chosen).map((v) => (
                          <option key={v} value={String(v)}>
                            {valueText(key, v)}
                          </option>
                        ))}
                      </select>
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="row gp-cpu-actions">
        <Button size="small" variant="ghost" disabled={disabled || cpu === null} onClick={() => void save({ cpu: null })}>
          {t('corepark.ui.reset')}
        </Button>
        <span className="small muted">{t('corepark.ui.helperNote')}</span>
      </div>

      <Level min="debug">
        <div className="gp-cpu-debug" data-search-id="games.profile.cpuDebug">
          <span className="label">{t('corepark.debug.title')}</span>
          {!state ? (
            <p className="small muted">{t('corepark.debug.reading')}</p>
          ) : (
            <>
              {state.scheme && <p className="small mono">{t('corepark.debug.plan', { name: state.scheme.name, guid: state.scheme.guid })}</p>}
              <p className="small mono">{t('corepark.debug.subgroup', { guid: SUB_PROCESSOR_GUID })}</p>
              <table className="gp-log-table">
                <caption className="sr-only">{t('corepark.debug.title')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('corepark.ui.colSetting')}</th>
                    <th scope="col">{t('corepark.debug.colAlias')}</th>
                    <th scope="col">{t('corepark.debug.colGuid')}</th>
                    <th scope="col">{t('corepark.debug.colAc')}</th>
                    <th scope="col">{t('corepark.debug.colDc')}</th>
                    <th scope="col">{t('corepark.debug.colRange')}</th>
                  </tr>
                </thead>
                <tbody>
                  {state.rows.map((r) => (
                    <tr key={r.key}>
                      <td>{t(`corepark.setting.${r.key}`)}</td>
                      <td className="mono">{r.alias}</td>
                      <td className="mono gp-log-detail">{r.guid}</td>
                      <td className="mono">{r.ac === null ? t('corepark.debug.absent') : `${r.ac} (0x${r.ac.toString(16)})`}</td>
                      <td className="mono">{r.dc === null ? t('corepark.debug.absent') : `${r.dc} (0x${r.dc.toString(16)})`}</td>
                      <td className="mono">{r.options.length > 0 ? r.options.join(', ') : r.min !== null && r.max !== null ? `${r.min}–${r.max}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {state.leftover ? (
                <Notice tone="warn">
                  <p>{t('corepark.debug.leftover', { game: state.leftover.gameName, at: fmt.date(new Date(state.leftover.at), { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), code: state.leftover.code })}</p>
                  <AsyncButton size="small" onRun={putBack}>
                    {t('corepark.debug.putBack')}
                  </AsyncButton>
                </Notice>
              ) : (
                <p className="small muted">{t('corepark.debug.nothingLeft')}</p>
              )}
            </>
          )}
        </div>
      </Level>
    </div>
  )
}
