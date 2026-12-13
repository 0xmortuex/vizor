/**
 * "When I play this game": one game's profile, a section of its game page (planc step 3: the everyday rows in a
 * card, the rest in one "More options (n)" fold at the end; the page adds its boost rows to the fold). Basic shows the
 * everyday choices, Advanced adds eye protection strength, the microphone preset, saved picture
 * profiles and what is on right now, Debug adds the log of what was applied and put back.
 * Every choice starts as "Don't change". What failed to apply or to be put back is shown here.
 * profaudio: Basic also has the output device and the voice changer (GameProfileSound.tsx). volmerge: Advanced shows
 * the game's app volume rule, the same one as on Audio › App volumes.
 * The crosshair choice is the game's existing `crosshair` field (the controller shows it while the
 * game runs and hides it when it exits); it is saved with games:save like the rest of the row.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { crosshairName, findCrosshair, STOCK_CROSSHAIRS } from '../../../shared/crosshair-presets'
import { MIC_PRESET_NAMES, type MicPresetName } from '../../../shared/mic'
import {
  emptyProfile,
  isEmptyProfile,
  lastRunOf,
  PROFILE_LOOKS,
  type ProfileLogEntry,
  type ProfileSettings,
  type ProfilesState,
  type ProfileRecordKind
} from '../../../shared/profiles'
import type { ScreenState } from '../../../shared/screen'
import type { ScreenColorState } from '../../../shared/screen-color'
import type { GameProfile } from '../../../shared/schemas'
import { errorMessage, invoke } from '../api'
import { useI18n, useT } from '../i18n'
import { Level, useLevel } from '../levels'
import { useApp } from '../state'
import { useSnapshot } from './Boost2'
import { Cpu, Crosshair as CrosshairIcon, Eye, Mic, Monitor, Palette, Rocket, SunMedium, Volume2 } from 'lucide-react'
import { Fold, HelpLine, Rows, Section, SettingRow, Slider, StatusChip, StretchPreview } from '../components/ds' // pplay: HelpLine; planc: the section, rows, fold, stretch preview
import { GameVolumesRule, OutputField, VoiceField } from './GameProfileSound' // profaudio; volmerge: GameVolumesRule
import { AsyncButton, Button, Card, Notice } from '../components/ui'
import './game-profile.css'
import { ObsGameFields } from './obs/ObsGameFields' // obs
import { CpuDetails, CpuField } from './GameProfileCpu' // corepark
import { GameEqField } from './footeq/FootEqCard' // footeq

const KEEP = ''

type Choice<T> = { value: string; label: string; data: T }

/** The select's value for a choice, and back. "" is always "Don't change". */
function resolutionValue(p: ProfileSettings): string {
  return p.resolution ? `${p.resolution.width}x${p.resolution.height}` : KEEP
}

function filterValue(p: ProfileSettings): string {
  if (!p.filter) return KEEP
  return p.filter.kind === 'off' ? 'off' : p.filter.kind === 'look' ? `look:${p.filter.look}` : `profile:${p.filter.name}`
}

function filterFrom(v: string): ProfileSettings['filter'] {
  if (v === KEEP) return null
  if (v === 'off') return { kind: 'off' }
  if (v.startsWith('look:')) return { kind: 'look', look: v.slice(5) as (typeof PROFILE_LOOKS)[number] }
  return { kind: 'profile', name: v.slice(8) }
}

/** `foldRows`: the page's own rows for the fold (SettingRows only), after the profile's Basic ones. */
export function GameProfilePanel({ game, running, foldRows }: { game: GameProfile; running: boolean; foldRows?: ReactNode }): ReactNode {
  const t = useT()
  const { fmt } = useI18n()
  const { run, data } = useApp()
  const { allows } = useLevel()
  const snap = useSnapshot<ProfilesState>(() => invoke('profiles:get'), 2500, `profiles-${game.id}`)
  const [screen, setScreen] = useState<ScreenState | null>(null)
  const [color, setColor] = useState<ScreenColorState | null>(null)
  const [readProblem, setReadProblem] = useState<string | null>(null)
  // The game's app volume rule (Audio › App volumes) counts as something chosen for this game.
  const [hasVolumeRule, setHasVolumeRule] = useState(false)
  useEffect(() => {
    let alive = true
    invoke('mixer:snapshot').then(
      (m) => alive && setHasVolumeRule((m.rules[game.id]?.entries.length ?? 0) > 0),
      (err: unknown) => alive && setReadProblem(errorMessage(err))
    )
    return () => {
      alive = false
    }
  }, [game.id])
  useEffect(() => {
    let alive = true
    Promise.all([invoke('screen:get'), invoke('screen:colorGet')]).then(
      ([s, c]) => {
        if (!alive) return
        setScreen(s)
        setColor(c)
      },
      (err: unknown) => alive && setReadProblem(errorMessage(err))
    )
    return () => {
      alive = false
    }
  }, [])

  const state = snap.value
  const profile = state?.profiles[game.id] ?? emptyProfile()
  const save = async (patch: Partial<ProfileSettings>): Promise<void> => {
    const next = { ...profile, ...patch }
    const r = await run(t('profiles.ui.saveAction'), () => invoke('profiles:set', game.id, next))
    if (r) snap.set(r)
  }
  const id = (what: string): string => `gp-${what}-${game.id}`

  // ---- what happened ----
  const active = state?.active?.gameId === game.id ? state.active : null
  const stuck = active !== null && !running
  const lastRun = state ? lastRunOf([...state.log].reverse(), game.id) : []
  const busyLine = running && lastRun[0]?.event === 'busy' ? lastRun[0] : null
  const applyFailures = lastRun.filter((e) => e.event === 'apply-failed')
  const empty = isEmptyProfile(profile) && !game.crosshair?.show && !hasVolumeRule
  const chip = empty
    ? { tone: 'off' as const, text: t('profiles.ui.chipNone') }
    : stuck
      ? { tone: 'danger' as const, text: t('profiles.ui.chipStuck') }
      : active
        ? { tone: 'ok' as const, text: t('profiles.ui.chipOn') }
        : busyLine
          ? { tone: 'warn' as const, text: t('profiles.ui.chipBusy') }
          : { tone: 'info' as const, text: t('profiles.ui.chipReady') }

  // ---- the choices ----
  const resolutions: Choice<{ width: number; height: number }>[] = (screen?.rows ?? []).map((r) => ({
    value: `${r.width}x${r.height}`,
    label: `${r.width} x ${r.height}${r.stretched ? ` · ${t('profiles.ui.stretched')}` : ''}${r.current ? ` · ${t('profiles.ui.now')}` : ''}`,
    data: { width: r.width, height: r.height }
  }))
  // A saved size that is no longer listed is still shown, so the select never lies about the choice.
  if (profile.resolution && !resolutions.some((r) => r.value === resolutionValue(profile))) {
    resolutions.push({ value: resolutionValue(profile), label: `${profile.resolution.width} x ${profile.resolution.height} · ${t('profiles.ui.notListed')}`, data: profile.resolution })
  }
  const savedFilters = color?.file.profiles.map((p) => p.name) ?? []
  const filterChosen = profile.filter?.kind === 'profile' ? profile.filter.name : null
  const showSaved = allows('advanced') || filterChosen !== null
  const crosshairs = [...data.crosshairs.map((c) => ({ id: c.id, name: c.name })), ...STOCK_CROSSHAIRS.map((c) => ({ id: c.id, name: crosshairName(c, t) }))]
  const xhChosen = game.crosshair?.show ? game.crosshair.presetId : null
  const xhMissing = xhChosen !== null && !findCrosshair(data.crosshairs, xhChosen)
  const saveCrosshair = (v: string): void => {
    void run(t('crosshair.game.saveAction'), () => invoke('games:save', { ...game, crosshair: v === KEEP ? null : { presetId: v, show: true } }))
  }

  // planc: the stretch preview, only while the chosen size is a stretched one and the screen's own size is known
  const chosenRow = screen?.rows.find((r) => `${r.width}x${r.height}` === resolutionValue(profile))
  const native = screen?.native ?? null
  const stretch = chosenRow && chosenRow.stretched && native ? { size: { width: chosenRow.width, height: chosenRow.height }, screen: native } : null

  return (
    // planc: a section of the game page; everyday rows in a card, the rest in one fold at the end
    <Section title={t('profiles.ui.title')} sub={t('profiles.ui.sub')} actions={<StatusChip tone={chip.tone}>{chip.text}</StatusChip>} searchId="games.profile">
      <div className="lyt-stack gp-notices">
        {state?.loadError && (
          <Notice tone="danger" title={t('profiles.ui.brokenTitle')}>
            <p>{state.loadError}</p>
            <AsyncButton size="small" onRun={() => run(t('profiles.ui.resetAction'), () => invoke('profiles:resetBroken')).then((r) => r && snap.set(r))}>{t('profiles.ui.reset')}</AsyncButton>
          </Notice>
        )}
        {snap.error && <Notice tone="warn">{snap.error}</Notice>}
        {readProblem && <Notice tone="warn">{t('profiles.ui.readProblem', { error: readProblem })}</Notice>}
        {busyLine && <Notice tone="warn" title={t('profiles.ui.busyTitle')}>{t('profiles.ui.busyBody', { other: busyLine.detail ?? '' })}</Notice>}
        {applyFailures.length > 0 && (
          <Notice tone="warn" title={t('profiles.ui.applyFailedTitle')}>
            <ul className="gp-problems">
              {applyFailures.map((e, i) => <li key={i}>{t('profiles.ui.stepError', { step: e.kind ? t(`profiles.kind.${e.kind}`) : '', error: e.detail ?? '' })}</li>)}
            </ul>
          </Notice>
        )}
        {stuck && active && (
          <Notice tone="danger" title={t('profiles.ui.stuckTitle')}>
            <ul className="gp-problems">
              {active.steps.map((s) => <li key={s.kind}>{t('profiles.ui.stuckLine', { step: t(`profiles.kind.${s.kind}`), before: s.before })}</li>)}
            </ul>
            <AsyncButton size="small" onRun={() => run(t('profiles.ui.retryAction'), () => invoke('profiles:retry')).then((r) => r && snap.set(r))}>{t('profiles.ui.retry')}</AsyncButton>
          </Notice>
        )}
        {screen?.safeMode && <div className="small muted gp-note"><HelpLine text={t('profiles.ui.safeMode')} /></div>}
      </div>

      <Card>
        <Rows>
          <SettingRow icon={Monitor} tint="display" title={t('profiles.kind.resolution')} help={t('profiles.ui.resolutionHint')} searchId="games.profile.resolution">
            {stretch && <StretchPreview size={stretch.size} screen={stretch.screen} label={t('profiles.ui.stretchPreview', { size: `${stretch.size.width} x ${stretch.size.height}` })} />}
            <select id={id('res')} className="input" aria-label={t('profiles.kind.resolution')} value={resolutionValue(profile)} disabled={!state} onChange={(e) => void save({ resolution: resolutions.find((r) => r.value === e.target.value)?.data ?? null })}>
              <option value={KEEP}>{t('profiles.ui.keep')}</option>
              {resolutions.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </SettingRow>
          <SettingRow icon={Palette} tint="display" title={t('profiles.kind.filter')} help={t('profiles.ui.filterHint')} searchId="games.profile.filter">
            <select id={id('filter')} className="input" aria-label={t('profiles.kind.filter')} value={filterValue(profile)} disabled={!state} onChange={(e) => void save({ filter: filterFrom(e.target.value) })}>
              <option value={KEEP}>{t('profiles.ui.keep')}</option>
              <option value="off">{t('profiles.value.filterOff')}</option>
              <optgroup label={t('profiles.ui.looks')}>
                {PROFILE_LOOKS.map((l) => <option key={l} value={`look:${l}`}>{t(`screen.look.${l}.name`)}</option>)}
              </optgroup>
              {showSaved && (savedFilters.length > 0 || filterChosen !== null) && (
                <optgroup label={t('profiles.ui.savedFilters')}>
                  {savedFilters.map((n) => <option key={n} value={`profile:${n}`}>{n}</option>)}
                  {filterChosen !== null && !savedFilters.includes(filterChosen) && <option value={`profile:${filterChosen}`}>{t('profiles.ui.deletedFilter', { name: filterChosen })}</option>}
                </optgroup>
              )}
            </select>
          </SettingRow>
          <SettingRow icon={CrosshairIcon} tint="play" title={t('profiles.kind.crosshair')} help={xhMissing ? t('crosshair.game.deleted') : t('profiles.ui.crosshairHint')} searchId="games.profile.crosshair">
            <select id={id('xh')} className="input" aria-label={t('profiles.kind.crosshair')} value={xhChosen ?? KEEP} onChange={(e) => saveCrosshair(e.target.value)}>
              <option value={KEEP}>{t('profiles.ui.keep')}</option>
              <optgroup label={t('profiles.ui.showCrosshair')}>
                {crosshairs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                {xhMissing && <option value={xhChosen}>{t('crosshair.deletedCrosshair')}</option>}
              </optgroup>
            </select>
          </SettingRow>
          {/* profaudio */}
          <OutputField id={id('output')} profile={profile} disabled={!state} save={save} />
        </Rows>
        <div className="gp-after">
          <div className="small muted gp-note"><HelpLine text={t('profiles.ui.rule')} /></div>

          {active && (
            <Level min="advanced">
              <div className="gp-now">
                <span className="label">{t('profiles.ui.nowOn')}</span>
                {active.steps.length === 0 ? (
                  <p className="small muted">{t('profiles.ui.nothingChanged')}</p>
                ) : (
                  <ul className="gp-steps">
                    {active.steps.map((s) => (
                      <li key={s.kind}>
                        <strong>{t(`profiles.kind.${s.kind}`)}</strong>
                        <span className="small muted">{t('profiles.ui.wasNow', { before: s.before, after: s.after })}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Level>
          )}

          <Level min="debug">
            <ProfileLog log={(state?.log ?? []).filter((e) => e.gameId === game.id).slice(0, 60)} fmtTime={(at) => `${fmt.date(new Date(at), { dateStyle: 'short' })} ${fmt.time(new Date(at), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`} onClear={async () => {
              const r = await run(t('profiles.ui.clearLogAction'), () => invoke('profiles:clearLog'))
              if (r) snap.set(r)
            }} />
          </Level>
        </div>
      </Card>

      {/* planc: "More options (n)": only SettingRows in here (the fold counts them); Advanced adds its rows */}
      <Fold id="game.profile">
        <SettingRow icon={Eye} tint="display" title={t('profiles.kind.eye')} searchId="games.profile.eye">
          <select id={id('eye')} className="input" aria-label={t('profiles.kind.eye')} value={profile.eye ? (profile.eye.on ? 'on' : 'off') : KEEP} disabled={!state} onChange={(e) => void save({ eye: e.target.value === KEEP ? null : e.target.value === 'on' ? { on: true, level: profile.eye?.on ? profile.eye.level : 50 } : { on: false } })}>
            <option value={KEEP}>{t('profiles.ui.keep')}</option>
            <option value="on">{t('profiles.ui.eyeOn')}</option>
            <option value="off">{t('profiles.value.eyeOff')}</option>
          </select>
        </SettingRow>
        <SettingRow icon={Rocket} tint="performance" title={t('profiles.kind.boost')} help={t('profiles.ui.boostHint')} searchId="games.profile.boost">
          <select id={id('boost')} className="input" aria-label={t('profiles.kind.boost')} value={profile.boost ?? KEEP} disabled={!state} onChange={(e) => void save({ boost: e.target.value === 'on' ? 'on' : null })}>
            <option value={KEEP}>{t('profiles.ui.keep')}</option>
            <option value="on">{t('profiles.value.boostOn')}</option>
          </select>
        </SettingRow>
        <CpuField id={id('cpu')} profile={profile} disabled={!state} save={save} /> {/* corepark */}
        <VoiceField id={id('voice')} profile={profile} disabled={!state} save={save} /> {/* profaudio */}
        <GameEqField id={id('eq')} preset={profile.eq?.preset ?? null} disabled={!state} save={(preset) => void save({ eq: preset === null ? null : { preset } })} /> {/* footeq */}
        {foldRows}
        <SettingRow min="advanced" icon={Mic} tint="sound" title={t('profiles.kind.mic')} help={t('profiles.ui.micHint')} searchId="games.profile.mic">
          <select id={id('mic')} className="input" aria-label={t('profiles.kind.mic')} value={profile.mic ?? KEEP} disabled={!state} onChange={(e) => void save({ mic: e.target.value === KEEP ? null : (e.target.value as MicPresetName) })}>
            <option value={KEEP}>{t('profiles.ui.keep')}</option>
            {MIC_PRESET_NAMES.map((n) => <option key={n} value={n}>{t(`mic.preset.${n}`)}</option>)}
          </select>
        </SettingRow>
        <Level min="advanced"><ObsGameFields profile={profile} disabled={!state} idOf={id} save={save} /></Level> {/* obs */}
        {profile.eye?.on && <EyeLevel id={id('eyelevel')} level={profile.eye.level} onCommit={(level) => void save({ eye: { on: true, level } })} />}
        {/* corepark: the values per side, under its row */}
        <SettingRow min="advanced" icon={Cpu} tint="performance" title={t('corepark.ui.advTitle')} desc={t('corepark.ui.advSub')} extra={<CpuDetails gameId={game.id} profile={profile} disabled={!state} save={save} />}>
          {null}
        </SettingRow>
        {/* volmerge: the mixer's rule for this game (Audio › App volumes), not a profile step */}
        <SettingRow min="advanced" icon={Volume2} tint="sound" title={t('profiles.ui.volumesTitle')} help={t('profiles.ui.volumesHint')} extra={<GameVolumesRule gameId={game.id} gameName={game.name} onRule={setHasVolumeRule} />}>
          {null}
        </SettingRow>
      </Fold>
    </Section>
  )
}

/** The eye protection strength: moves freely, saved when the slider is let go (not at every step). */
function EyeLevel({ id, level, onCommit }: { id: string; level: number; onCommit: (level: number) => void }): ReactNode {
  const t = useT()
  const [value, setValue] = useState(level)
  useEffect(() => setValue(level), [level])
  const commit = (): void => {
    if (value !== level) onCommit(value)
  }
  return (
    // planc: a row of the fold, Advanced
    <SettingRow min="advanced" icon={SunMedium} tint="display" title={t('profiles.ui.eyeLevel', { level: value })}>
      <Slider id={id} className="gp-range" aria-label={t('profiles.ui.eyeLevel', { level: value })} min={0} max={100} step={5} value={value} onChange={(e) => setValue(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
    </SettingRow>
  )
}

function ProfileLog({ log, fmtTime, onClear }: { log: ProfileLogEntry[]; fmtTime: (at: string) => string; onClear: () => Promise<void> }): ReactNode {
  const t = useT()
  const tone = (e: ProfileLogEntry['event']): string => (e === 'apply-failed' || e === 'restore-failed' ? 'danger' : e === 'busy' || e === 'blocked' ? 'warn' : '')
  const step = (k: ProfileRecordKind | null): string => (k ? t(`profiles.kind.${k}`) : '')
  return (
    <div className="gp-log" data-search-id="games.profile.log">
      <div className="row between">
        <span className="label">{t('profiles.ui.log')}</span>
        <Button size="small" variant="ghost" disabled={log.length === 0} onClick={() => void onClear()}>{t('profiles.ui.clearLog')}</Button>
      </div>
      {log.length === 0 ? (
        <p className="small muted">{t('profiles.ui.logEmpty')}</p>
      ) : (
        <table className="gp-log-table">
          <caption className="sr-only">{t('profiles.ui.log')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('profiles.ui.logWhen')}</th>
              <th scope="col">{t('profiles.ui.logWhat')}</th>
              <th scope="col">{t('profiles.ui.logStep')}</th>
              <th scope="col">{t('profiles.ui.logDetail')}</th>
            </tr>
          </thead>
          <tbody>
            {log.map((e, i) => (
              <tr key={i} data-tone={tone(e.event)}>
                <td className="mono">{fmtTime(e.at)}</td>
                <td>{t(`profiles.event.${e.event}`)}</td>
                <td>{step(e.kind)}</td>
                <td className="gp-log-detail">{e.detail ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
