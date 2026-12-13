/**
 * profaudio: the sound choices of "When I play this game". Basic: the output device and the voice
 * changer, each starting as "Don't change"; the panel saves them through `save` like its other choices.
 * volmerge: Advanced shows the game's app volume rule, which is the mixer's (Audio › App volumes), not the profile's.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { MixerSnapshot } from '../../../shared/mixer'
import type { OutputDevicesState, ProfileSettings } from '../../../shared/profiles'
import { VOICEFX_PRESET_IDS, type VoiceFxPresetId } from '../../../shared/voicefx-effects'
import { errorMessage, invoke } from '../api'
import { useT } from '../i18n'
import { AudioLines, Volume2 } from 'lucide-react'
import { Notice } from '../components/ui'
import { SettingRow } from '../components/ds' // planc: rows
import { useApp } from '../state' // volmerge
import { RuleEditor } from './Audio/MixerRuleEditor' // volmerge: the same editor as Audio › App volumes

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
    // planc: a row of "When I play this game"
    <SettingRow icon={Volume2} tint="sound" title={t('profiles.kind.output')} help={problem !== null ? t('profiles.ui.outputProblem', { error: problem }) : t('profiles.ui.outputHint')} searchId="games.profile.output">
      <select
        id={id}
        className="input"
        aria-label={t('profiles.kind.output')}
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
    </SettingRow>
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
    // planc: a row of "When I play this game" (in its fold)
    <SettingRow icon={AudioLines} tint="sound" title={t('profiles.kind.voice')} help={t('profiles.ui.voiceHint')} searchId="games.profile.voice">
      <select id={id} className="input" aria-label={t('profiles.kind.voice')} value={voiceValue(profile)} disabled={disabled} onChange={(e) => void save({ voice: voiceFrom(e.target.value) })}>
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
    </SettingRow>
  )
}

// volmerge: begin
/**
 * App volumes for this game (Advanced): the mixer's rule for the game, the very same one Audio › App volumes
 * edits (mixer:saveRule). It is not a profile step: it is applied by the mixer when the game runs.
 */
export function GameVolumesRule({ gameId, gameName, onRule }: { gameId: string; gameName: string; onRule?: (has: boolean) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [snap, setSnap] = useState<MixerSnapshot | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('mixer:snapshot').then(
      (s) => {
        if (!alive) return
        setSnap(s)
        setReadError(null)
      },
      (err: unknown) => alive && setReadError(errorMessage(err))
    )
    return () => {
      alive = false
    }
  }, [])
  const problem = readError ?? snap?.problem ?? null
  return (
    // planc: the title and hint are the row's (GameProfilePanel)
    <div className="gp-vol" data-search-id="games.profile.volumes" role="group" aria-label={t('profiles.ui.volumesTitle')}>
      {problem !== null && <Notice tone="warn">{t('profiles.ui.volumesProblem', { error: problem })}</Notice>}
      {snap !== null && (
        <RuleEditor
          gameId={gameId}
          gameName={gameName}
          saved={snap.rules[gameId]?.entries ?? []}
          apps={snap.apps}
          onSave={(id, entries) =>
            void run(t('audio.mixer.saveRuleRun'), () => invoke('mixer:saveRule', { gameId: id, entries })).then((s) => {
              if (!s) return
              setSnap(s)
              onRule?.((s.rules[id]?.entries.length ?? 0) > 0)
            })
          }
        />
      )}
    </div>
  )
}
// volmerge: end
