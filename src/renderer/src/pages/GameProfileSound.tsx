/**
 * profaudio: the sound choices of "When I play this game". Basic: the output device and the voice
 * changer. Advanced: app volumes (the mixer's entries: "discord.exe 60%"). Each starts as "Don't change".
 * The panel saves through `save` like its other choices.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { MixerApp, MixerRuleEntry } from '../../../shared/mixer'
import type { OutputDevicesState, ProfileSettings } from '../../../shared/profiles'
import { VOICEFX_PRESET_IDS, type VoiceFxPresetId } from '../../../shared/voicefx-effects'
import { errorMessage, invoke } from '../api'
import { useI18n, useT } from '../i18n'
import { Button, Field, Notice } from '../components/ui'

const KEEP = ''

type Save = (patch: Partial<ProfileSettings>) => Promise<void>

/** Windows' default playback device while the game runs. A saved device that is unplugged now is still shown, marked. */
export function OutputField({ id, profile, disabled, save }: { id: string; profile: ProfileSettings; disabled: boolean; save: Save }): ReactNode {
  const t = useT()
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
  const chosen = profile.output
  const missing = chosen !== null && list !== null && !devices.some((d) => d.id === chosen.id)
  const problem = readError ?? list?.problem ?? null
  return (
    <Field label={t('profiles.kind.output')} htmlFor={id} hint={problem !== null ? t('profiles.ui.outputProblem', { error: problem }) : t('profiles.ui.outputHint')} searchId="games.profile.output">
      <select
        id={id}
        className="input"
        value={chosen?.id ?? KEEP}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value
          const d = devices.find((x) => x.id === v)
          void save({ output: v === KEEP ? null : d ? { id: d.id, name: d.name.slice(0, 120) } : chosen })
        }}
      >
        <option value={KEEP}>{t('profiles.ui.keep')}</option>
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.id === list?.defaultId ? `${d.name} · ${t('profiles.ui.outputNow')}` : d.name}
          </option>
        ))}
        {chosen !== null && (missing || list === null) && <option value={chosen.id}>{missing ? t('profiles.ui.outputMissing', { name: chosen.name }) : chosen.name}</option>}
      </select>
    </Field>
  )
}

function voiceValue(p: ProfileSettings): string {
  if (!p.voice) return KEEP
  if (!p.voice.on) return 'off'
  return p.voice.preset ? `preset:${p.voice.preset}` : 'on'
}

function voiceFrom(v: string): ProfileSettings['voice'] {
  if (v === KEEP) return null
  if (v === 'off') return { on: false }
  if (v === 'on') return { on: true, preset: null }
  return { on: true, preset: v.slice(7) as VoiceFxPresetId }
}

/** The voice changer: off, on as it is set, or on with one of its presets. */
export function VoiceField({ id, profile, disabled, save }: { id: string; profile: ProfileSettings; disabled: boolean; save: Save }): ReactNode {
  const t = useT()
  return (
    <Field label={t('profiles.kind.voice')} htmlFor={id} hint={t('profiles.ui.voiceHint')} searchId="games.profile.voice">
      <select id={id} className="input" value={voiceValue(profile)} disabled={disabled} onChange={(e) => void save({ voice: voiceFrom(e.target.value) })}>
        <option value={KEEP}>{t('profiles.ui.keep')}</option>
        <option value="off">{t('profiles.value.voiceOff')}</option>
        <option value="on">{t('profiles.ui.voiceOnNow')}</option>
        <optgroup label={t('profiles.ui.voicePresets')}>
          {VOICEFX_PRESET_IDS.map((p) => (
            <option key={p} value={`preset:${p}`}>
              {t(`audio.vfx.preset.${p}`)}
            </option>
          ))}
        </optgroup>
      </select>
    </Field>
  )
}

const STEPS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]

/** App volumes for this game (Advanced): the same choices as a rule on Audio › App volumes, saved with the button. */
export function VolumesEditor({ gameId, profile, disabled, save }: { gameId: string; profile: ProfileSettings; disabled: boolean; save: Save }): ReactNode {
  const { t, fmt } = useI18n()
  const saved = profile.volumes ?? []
  const [rows, setRows] = useState<MixerRuleEntry[]>(saved)
  const [adding, setAdding] = useState('')
  const [apps, setApps] = useState<MixerApp[]>([])
  const [listError, setListError] = useState<string | null>(null)
  const savedKey = JSON.stringify(saved)
  useEffect(() => setRows(JSON.parse(savedKey) as MixerRuleEntry[]), [savedKey])
  useEffect(() => {
    let alive = true
    invoke('mixer:snapshot').then(
      (s) => {
        if (!alive) return
        setApps(s.apps)
        setListError(s.problem)
      },
      (err: unknown) => alive && setListError(errorMessage(err))
    )
    return () => {
      alive = false
    }
  }, [])
  const dirty = JSON.stringify(rows) !== savedKey
  const listId = `gp-vol-apps-${gameId}`
  const add = (): void => {
    const exe = adding.trim().toLowerCase()
    if (exe === '' || rows.some((r) => r.app === exe)) return
    setRows([...rows, { app: exe, volume: 50 }])
    setAdding('')
  }
  const change = (i: number, next: MixerRuleEntry): void => setRows(rows.map((x, j) => (j === i ? next : x)))
  return (
    <div className="gp-vol" data-search-id="games.profile.volumes" role="group" aria-labelledby={`gp-vol-title-${gameId}`}>
      <span className="label" id={`gp-vol-title-${gameId}`}>
        {t('profiles.ui.volumesTitle')}
      </span>
      <p className="small muted gp-vol-hint">{t('profiles.ui.volumesHint')}</p>
      {listError !== null && <Notice tone="warn">{t('profiles.ui.volumesProblem', { error: listError })}</Notice>}
      {rows.length === 0 && <p className="small muted gp-vol-hint">{t('profiles.ui.volumesNone')}</p>}
      {rows.map((r, i) => (
        <div key={r.app} className="gp-vol-line">
          <span className="gp-vol-app">{r.app}</span>
          <label className="small">
            {t('audio.mixer.volume')}{' '}
            <select
              className="input"
              aria-label={t('audio.mixer.volumeFor', { app: r.app })}
              value={r.volume === undefined ? '' : String(r.volume)}
              onChange={(e) => {
                const { volume: _v, ...rest } = r
                void _v
                change(i, e.target.value === '' ? rest : { ...rest, volume: Number(e.target.value) })
              }}
            >
              <option value="">{t('audio.mixer.leave')}</option>
              {STEPS.map((n) => (
                <option key={n} value={n}>
                  {fmt.percent(n)}
                </option>
              ))}
            </select>
          </label>
          <label className="small">
            {t('audio.mixer.muteLabel')}{' '}
            <select
              className="input"
              aria-label={t('audio.mixer.muteFor', { app: r.app })}
              value={r.mute === undefined ? '' : r.mute ? 'mute' : 'unmute'}
              onChange={(e) => {
                const { mute: _m, ...rest } = r
                void _m
                change(i, e.target.value === '' ? rest : { ...rest, mute: e.target.value === 'mute' })
              }}
            >
              <option value="">{t('audio.mixer.leave')}</option>
              <option value="mute">{t('audio.mixer.muteIt')}</option>
              <option value="unmute">{t('audio.mixer.unmute')}</option>
            </select>
          </label>
          <Button size="small" variant="ghost" icon={Trash2} iconOnly aria-label={t('audio.mixer.removeFromRule', { app: r.app })} onClick={() => setRows(rows.filter((_, j) => j !== i))} />
          {r.volume === undefined && r.mute === undefined && <span className="small muted">{t('audio.mixer.chooseOne')}</span>}
        </div>
      ))}
      <div className="gp-vol-add">
        <input
          className="input"
          list={listId}
          placeholder={t('audio.mixer.programPlaceholder')}
          aria-label={t('profiles.ui.volumesAdd')}
          value={adding}
          disabled={disabled}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add()
          }}
        />
        <datalist id={listId}>
          {apps
            .filter((a) => a.protectedReason === null)
            .map((a) => (
              <option key={a.exe} value={a.exe}>
                {a.name}
              </option>
            ))}
        </datalist>
        <Button size="small" icon={Plus} onClick={add} disabled={disabled || adding.trim() === ''}>
          {t('audio.mixer.addProgram')}
        </Button>
        <Button size="small" variant="primary" disabled={disabled || !dirty || rows.some((r) => r.volume === undefined && r.mute === undefined)} onClick={() => void save({ volumes: rows.length === 0 ? null : rows })}>
          {t('profiles.ui.volumesSave')}
        </Button>
      </div>
    </div>
  )
}
