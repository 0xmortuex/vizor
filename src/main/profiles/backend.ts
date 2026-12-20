/**
 * How a game profile reaches the features that own each setting. Every step calls the existing
 * service (resolution, picture filter, eye protection, microphone, advanced boost; profaudio: the
 * default output device and the voice changer; volmerge: the app mixer only to put back a v2.4.38 `volumes` step); none
 * of the logic of those features is repeated here. The services are narrow interfaces, so tests pass
 * fakes and the real classes fit.
 */
import { z } from 'zod'
import { PRESETS, type TweakId } from '../../shared/boost2'
import { micSettingsSchema, type MicPresetName, type MicSettings } from '../../shared/mic'
import { wantedCode, type ProfileRecordKind, type ProfileSettings, type ProfileStepKind } from '../../shared/profiles' // volmerge: ProfileRecordKind
// profaudio: begin
import { PROFILE_OUTPUT_ROLES, type OutputDeviceList, type ProfileOutputRole } from '../../shared/profiles'
import { MIXER_MAX_ENTRIES_PER_RULE, mixerRuleEntrySchema, type MixerSnapshot } from '../../shared/mixer'
import { effectsOf, presetFor, voiceFxEffectSchemas, type VoiceFxEffects, type VoiceFxPresetId } from '../../shared/voicefx-effects'
import type { VoiceFxService } from '../voicefx/service'
import type { MixerRestoreResult } from '../mixer/service'
import type { OutputDeviceBackend } from '../audio/output-device'
// profaudio: end
import type { ExactMode, ScreenState, Size } from '../../shared/screen'
import { currentLook, filterModeSchema, filterParamsSchema, type FilterMode, type FilterParams, type LookKey, type ScreenColorState } from '../../shared/screen-color'
import type { RestoreResult } from '../../shared/types'
import { obsTokenSchema, type ObsToken, type ProfileObs } from '../../shared/obs' // obs
import { cpuTokenSchema } from '../../shared/corepark' // corepark
import type { CoreParkService } from '../corepark/service' // corepark
import { eqPresetIdSchema, type EqPresetId } from '../../shared/footeq' // footeq
import type { ProfileBackend, StepPlan } from './engine'
import { t } from '../i18n'

export interface ResolutionLike {
  state(): ScreenState
  /** refresh: a profile switches with `remember: false` so the Screen page's Go back target stays the user's. */
  apply(size: Size, opts?: { remember?: boolean }): ScreenState
  /** The mode in use now: size, refresh rate and stretch. */
  exactNow(): ExactMode
  /** Put back exactly this mode. */
  restore(mode: ExactMode): ScreenState
}

export interface ColorLike {
  state(): ScreenColorState
  applyLook(key: LookKey): Promise<ScreenColorState>
  setFilterOn(on: boolean): Promise<ScreenColorState>
  loadProfile(name: string): Promise<ScreenColorState>
  setMode(mode: FilterMode): Promise<ScreenColorState>
  setParams(patch: Partial<FilterParams>): Promise<ScreenColorState>
  setEye(patch: { on?: boolean; level?: number }): Promise<ScreenColorState>
}

export interface MicLike {
  settings(): MicSettings
  setPreset(name: MicPresetName): Promise<void>
  restoreSettings(saved: MicSettings): Promise<void>
}

export interface BoostLike {
  boostOn(gameId: string): boolean
  config(gameId: string): { tweaks: readonly TweakId[] }
  apply(gameId: string, tweaks?: readonly TweakId[]): Promise<void>
  restoreRunning(gameId: string): Promise<RestoreResult>
}

// profaudio: begin
/** The voice changer service (VoiceFxService), narrowed. */
export interface VoiceLike {
  isRunning(): boolean
  /** The effect values saved now (voicefx.json). */
  effects(): VoiceFxEffects
  setPreset(id: VoiceFxPresetId): Promise<void>
  /** Put these exact values back (they are saved, and sent to the engine when it runs). */
  setEffects(values: VoiceFxEffects): Promise<void>
  start(): Promise<void>
  stop(): Promise<void>
}

/** The voice changer service as a profile uses it: every call is the service's own. */
export function voiceLikeOf(s: VoiceFxService): VoiceLike {
  return {
    isRunning: () => s.isRunning(),
    effects: () => effectsOf(s.snapshot().file),
    setPreset: async (id) => {
      await s.setPreset(id)
    },
    setEffects: async (values) => {
      await s.set({ ...values })
    },
    start: async () => {
      await s.start()
    },
    stop: async () => {
      await s.stop()
    }
  }
}

/**
 * volmerge: the app mixer (MixerService), only to put back a `volumes` step v2.4.38 left on (a crash, or
 * History's Undo). App volumes per game are the mixer's own rule now; a profile never sets them.
 */
export interface MixerLike {
  snapshot(): Promise<MixerSnapshot>
  legacyProfileRelease(gameId: string): Promise<MixerRestoreResult>
  legacyProfileHolds(gameId: string): boolean
}
// profaudio: end
// obs: begin
/** OBS through obs-websocket (src/main/obs/service.ts): only what Vizor started is put back. */
export interface ObsLike {
  profilePlan(o: ProfileObs): Promise<{ before: string; already: boolean }>
  profileApply(o: ProfileObs): Promise<ObsToken>
  profileUndo(token: ObsToken): Promise<string | null>
  profileNow(token: ObsToken): string
}
// obs: end
/** corepark: the CPU step (src/main/corepark/service.ts). */
export type CpuLike = Pick<CoreParkService, 'plan' | 'apply' | 'undo' | 'current'> // corepark
// footeq: begin
/** The Game EQ through Equalizer APO (src/main/footeq/service.ts). */
export interface EqLike {
  activePreset(): EqPresetId
  /** Raises with the reason when the preset cannot be changed now (Vizor is not connected to EAPO). */
  profileReady(): Promise<void>
  profileApply(id: EqPresetId): Promise<void>
  profileRestore(id: EqPresetId): Promise<void>
}
const eqTokenSchema = z.object({ before: eqPresetIdSchema }).strict()
// footeq: end

export interface ProfileBackendDeps {
  resolution: ResolutionLike
  color: ColorLike
  mic: MicLike
  boost: BoostLike
  // profaudio: begin
  output: OutputDeviceBackend
  voice: VoiceLike
  mixer: MixerLike
  // profaudio: end
  obs?: ObsLike // obs
  cpu?: CpuLike // corepark
  eq?: EqLike // footeq
}

const sizeCode = (s: Size): string => `${s.width} x ${s.height}`

const filterTokenSchema = z.object({ on: z.boolean(), mode: filterModeSchema, params: filterParamsSchema }).strict()
const eyeTokenSchema = z.object({ on: z.boolean(), level: z.number().int().min(0).max(100) }).strict()
// refresh: the rate and stretch are kept so the exact mode comes back; a token written before they were (a profile
// still on from an older version) holds only the size and goes back at that size's highest rate, as it did then.
const sizeTokenSchema = z
  .object({ width: z.number().int().min(1), height: z.number().int().min(1), refreshHz: z.number().int().min(1).max(1000).optional(), stretch: z.boolean().optional() })
  .strict()
const micTokenSchema = z.object({ settings: micSettingsSchema }).strict()
const boostTokenSchema = z.object({ gameId: z.string().min(1).max(80) }).strict()
// profaudio: begin
const outputTokenSchema = z
  .object({ console: z.string().max(300).nullable(), multimedia: z.string().max(300).nullable(), name: z.string().max(120), wanted: z.string().max(300) })
  .strict()
const voiceTokenSchema = z.object({ running: z.boolean(), effects: z.object(voiceFxEffectSchemas).strict() }).strict()
// volmerge: v2.4.38's token of a `volumes` step, read only to put the step back
const volumesTokenSchema = z.object({ gameId: z.string().min(1).max(80), apps: z.array(mixerRuleEntrySchema.shape.app).max(MIXER_MAX_ENTRIES_PER_RULE) }).strict()

const nameOfDevice = (list: OutputDeviceList, id: string | null): string => (id === null ? 'none' : (list.devices.find((d) => d.id === id)?.name ?? id))

/** "discord.exe 80%; spotify.exe not running": what the programs of a volume rule have now. */
function volumesNow(snap: MixerSnapshot, apps: readonly string[]): string {
  if (!snap.supported || snap.problem !== null) throw new Error(snap.problem ?? t('profiles.vol.err.unavailable'))
  return apps
    .map((exe) => {
      const a = snap.apps.find((x) => x.exe === exe)
      return a ? `${exe} ${a.volume}%${a.muted ? ', muted' : ''}` : `${exe} not running`
    })
    .join('; ')
    .slice(0, 200)
}
// profaudio: end

function sameParams(a: FilterParams, b: FilterParams): boolean {
  return (Object.keys(a) as (keyof FilterParams)[]).every((k) => a[k] === b[k])
}

export function createProfileBackend(d: ProfileBackendDeps): ProfileBackend {
  // ---- reading the value now as a fixed code --------------------------------------------------------------
  const currentSize = (): Size => {
    const s = d.resolution.state()
    if (!s.current) throw new Error(s.problem ?? t('profiles.err.resUnreadable'))
    return { width: s.current.width, height: s.current.height }
  }
  const filterCode = (s: ScreenColorState): string => {
    if (!s.filterOn) return 'filter off'
    const p = s.file.filter.params
    const named = s.file.profiles.find((x) => x.mode === s.file.filter.mode && sameParams(x.params, p))
    if (named) return `profile ${named.name}`
    const look = currentLook(p)
    return look && look !== 'normal' ? `look ${look}` : 'filter custom'
  }
  const eyeCode = (s: ScreenColorState): string => (s.file.eye.on ? `eye on ${s.file.eye.level}` : 'eye off')
  const codeNow = (kind: ProfileStepKind, gameId: string | null): string => {
    switch (kind) {
      case 'resolution':
        return sizeCode(currentSize())
      case 'filter':
        return filterCode(d.color.state())
      case 'eye':
        return eyeCode(d.color.state())
      case 'mic':
        return `preset ${d.mic.settings().preset}`
      case 'boost':
        return gameId !== null && d.boost.boostOn(gameId) ? 'boost on' : 'boost off'
      // profaudio: the sound steps read asynchronously (codeNowAsync)
      case 'output':
      case 'voice':
        throw new Error(`${kind} is read with codeNowAsync`)
      case 'obs': // obs: read through the OBS service (plan/current), never here
      case 'cpu': // corepark: read through the CPU service (plan/current), never here
        return ''
      case 'eq': // footeq
        return `eq ${needEq().activePreset()}`
    }
  }
  // profaudio: begin
  const voiceCode = (): string => {
    if (!d.voice.isRunning()) return 'voice off'
    const p = presetFor(d.voice.effects())
    return p === 'custom' ? 'voice on custom' : `voice on ${p}`
  }
  const codeNowAsync = async (kind: ProfileRecordKind, gameId: string | null, apps: readonly string[]): Promise<string> => {
    switch (kind) {
      case 'output': {
        const list = await d.output.list()
        return `output ${nameOfDevice(list, list.console)}`
      }
      case 'voice':
        return voiceCode()
      case 'volumes': // volmerge: a v2.4.38 step still on
        return volumesNow(await d.mixer.snapshot(), apps)
      default:
        return codeNow(kind, gameId)
    }
  }
  // profaudio: end
  // footeq: begin
  const needEq = (): EqLike => {
    if (!d.eq) throw new Error(t('footeq.err.notReady'))
    return d.eq
  }
  // footeq: end
  // obs: begin
  const needObs = (): ObsLike => {
    if (!d.obs) throw new Error(t('obs.err.notReady'))
    return d.obs
  }
  // obs: end
  // corepark: begin
  const needCpu = (): CpuLike => {
    if (!d.cpu) throw new Error(t('corepark.err.notReady'))
    return d.cpu
  }
  // corepark: end

  // ---- the value wanted, in words for the log ----------------------------------------------------------------
  const wordsFor = (kind: ProfileStepKind, p: ProfileSettings): string => {
    switch (kind) {
      case 'resolution':
        return p.resolution ? sizeCode(p.resolution) : ''
      case 'filter':
        if (!p.filter) return ''
        return p.filter.kind === 'off' ? t('profiles.value.filterOff') : p.filter.kind === 'look' ? t(`screen.look.${p.filter.look}.name`) : p.filter.name
      case 'eye':
        if (!p.eye) return ''
        return p.eye.on ? t('profiles.value.eyeOn', { level: p.eye.level }) : t('profiles.value.eyeOff')
      case 'mic':
        return p.mic ? t(`mic.preset.${p.mic}`) : ''
      case 'boost':
        return t('profiles.value.boostOn')
      // profaudio: begin
      case 'output':
        return p.output?.name ?? ''
      case 'voice':
        if (!p.voice) return ''
        if (!p.voice.on) return t('profiles.value.voiceOff')
        return p.voice.preset ? t('profiles.value.voiceOnPreset', { preset: t(`audio.vfx.preset.${p.voice.preset}`) }) : t('profiles.value.voiceOn')
      // profaudio: end
      case 'eq': // footeq
        return p.eq ? t(`footeq.preset.${p.eq.preset}`) : ''
      case 'obs': // obs
        return p.obs ? [p.obs.start === 'record' ? t('obs.profile.startRecord') : p.obs.start === 'replay' ? t('obs.profile.startReplay') : null, p.obs.scene !== null ? t('obs.profile.sceneValue', { scene: p.obs.scene }) : null].filter((x) => x !== null).join(', ') : ''
      case 'cpu': // corepark
        return p.cpu ? t(`corepark.preset.${p.cpu.preset}`) : ''
    }
  }

  // profaudio: begin
  /** The plan of a sound step. A device that is not connected fails here, with its name. */
  const planSound = async (kind: 'output' | 'voice', p: ProfileSettings, after: string, afterText: string): Promise<StepPlan> => {
    switch (kind) {
      case 'output': {
        const want = p.output
        if (!want) throw new Error('no output device choice')
        const list = await d.output.list()
        if (!list.devices.some((x) => x.id === want.id)) throw new Error(t('profiles.out.err.missing', { name: want.name }))
        const before = `output ${nameOfDevice(list, list.console)}`.slice(0, 200)
        return { already: PROFILE_OUTPUT_ROLES.every((r) => list[r] === want.id), before, after: after.slice(0, 200), afterText }
      }
      case 'voice': {
        const v = p.voice
        if (!v) throw new Error('no voice changer choice')
        const before = voiceCode()
        const running = d.voice.isRunning()
        const already = v.on ? running && (v.preset === null || presetFor(d.voice.effects()) === v.preset) : !running
        return { already, before, after, afterText }
      }
    }
  }
  // profaudio: end

  return {
    async plan(kind, p, game): Promise<StepPlan> {
      const after = wantedCode(kind, p)
      const afterText = wordsFor(kind, p)
      // A choice that can no longer be done is a failure with the reason, not a quiet skip.
      if (kind === 'filter' && p.filter?.kind === 'profile') {
        const name = p.filter.name
        if (!d.color.state().file.profiles.some((x) => x.name === name)) throw new Error(t('profiles.err.filterProfileGone', { name }))
      }
      // profaudio: begin
      if (kind === 'output' || kind === 'voice') return planSound(kind, p, after, afterText)
      // profaudio: end
      // obs: begin
      if (kind === 'obs') {
        if (!p.obs) throw new Error('no OBS choice')
        const r = await needObs().profilePlan(p.obs)
        return { already: r.already, before: r.before, after, afterText }
      }
      // obs: end
      // corepark: begin
      if (kind === 'cpu') {
        if (!p.cpu) throw new Error('no CPU choice')
        const r = await needCpu().plan(p.cpu)
        return { already: r.already, before: r.before, after: r.after, afterText }
      }
      // corepark: end
      // footeq: begin (not connected to EAPO: a failure with the reason, not a quiet skip)
      if (kind === 'eq') {
        if (!p.eq) throw new Error('no Game EQ choice')
        await needEq().profileReady()
      }
      // footeq: end
      const before = codeNow(kind, game.id)
      let already = before === after
      if (kind === 'filter' && p.filter?.kind === 'profile') {
        // Two saved profiles may hold the same values: compare the values, not the name.
        const s = d.color.state()
        const want = s.file.profiles.find((x) => x.name === (p.filter as { name: string }).name)
        already = s.filterOn && want !== undefined && want.mode === s.file.filter.mode && sameParams(want.params, s.file.filter.params)
      }
      return { already, before, after, afterText }
    },

    async apply(kind, p, game, save): Promise<Record<string, unknown>> {
      switch (kind) {
        case 'resolution': {
          const before = d.resolution.exactNow()
          save({ ...before })
          d.resolution.apply(p.resolution as Size, { remember: false })
          return { ...before }
        }
        case 'filter': {
          const s = d.color.state()
          const token = { on: s.filterOn, mode: s.file.filter.mode, params: { ...s.file.filter.params } }
          const f = p.filter
          if (!f) throw new Error('no filter choice')
          save(token)
          if (f.kind === 'off') await d.color.setFilterOn(false)
          else if (f.kind === 'look') await d.color.applyLook(f.look)
          else {
            await d.color.loadProfile(f.name)
            await d.color.setFilterOn(true)
          }
          return token
        }
        case 'eye': {
          const s = d.color.state()
          const token = { on: s.file.eye.on, level: s.file.eye.level }
          const e = p.eye
          if (!e) throw new Error('no eye protection choice')
          save(token)
          await d.color.setEye(e.on ? { on: true, level: e.level } : { on: false })
          return token
        }
        case 'mic': {
          const token = { settings: { ...d.mic.settings() } }
          if (!p.mic) throw new Error('no microphone choice')
          save(token)
          await d.mic.setPreset(p.mic)
          return token
        }
        case 'boost': {
          const tweaks = d.boost.config(game.id).tweaks
          // The Games page boosts with Safe when no preset was chosen; a profile does the same.
          await d.boost.apply(game.id, tweaks.length > 0 ? tweaks : (PRESETS.find((x) => x.id === 'safe')?.tweaks ?? []))
          return { gameId: game.id }
        }
        // profaudio: begin
        case 'output': {
          const want = p.output
          if (!want) throw new Error('no output device choice')
          const list = await d.output.list()
          if (!list.devices.some((x) => x.id === want.id)) throw new Error(t('profiles.out.err.missing', { name: want.name }))
          const token = { console: list.console, multimedia: list.multimedia, name: nameOfDevice(list, list.console).slice(0, 120), wanted: want.id }
          save(token)
          for (const role of PROFILE_OUTPUT_ROLES) {
            if (list[role] === want.id) continue
            try {
              await d.output.setDefault(want.id, role)
            } catch (err) {
              // The roles already switched go back before the step is reported as failed.
              for (const done of PROFILE_OUTPUT_ROLES.slice(0, PROFILE_OUTPUT_ROLES.indexOf(role))) {
                const was = list[done]
                if (was !== null && was !== want.id) await d.output.setDefault(was, done)
              }
              throw err
            }
          }
          return token
        }
        case 'voice': {
          const v = p.voice
          if (!v) throw new Error('no voice changer choice')
          const token = { running: d.voice.isRunning(), effects: { ...d.voice.effects() } }
          save(token)
          if (!v.on) {
            if (token.running) await d.voice.stop()
            return token
          }
          if (v.preset) await d.voice.setPreset(v.preset)
          if (!token.running) {
            try {
              await d.voice.start()
            } catch (err) {
              // The preset's values go back: the step failed, nothing of it stays.
              if (v.preset) await d.voice.setEffects(token.effects)
              throw err
            }
          }
          return token
        }
        // profaudio: end
        case 'obs': {
          // obs
          if (!p.obs) throw new Error('no OBS choice')
          return { ...(await needObs().profileApply(p.obs)) }
        }
        case 'cpu': {
          // corepark
          if (!p.cpu) throw new Error('no CPU choice')
          return { ...(await needCpu().apply(p.cpu, game.name)) }
        }
        case 'eq': {
          // footeq
          if (!p.eq) throw new Error('no Game EQ choice')
          const token = { before: needEq().activePreset() }
          save(token)
          await needEq().profileApply(p.eq.preset)
          return token
        }
      }
    },

    async undo(kind, token, afterRestart): Promise<string | null> {
      switch (kind) {
        case 'resolution': {
          const before = sizeTokenSchema.parse(token)
          if (before.refreshHz !== undefined) d.resolution.restore({ width: before.width, height: before.height, refreshHz: before.refreshHz, stretch: before.stretch ?? false })
          else d.resolution.apply({ width: before.width, height: before.height }, { remember: false })
          return null
        }
        case 'filter': {
          const before = filterTokenSchema.parse(token)
          // The filter is never on after a restart (only its settings are kept): the settings go back, the filter stays off.
          const on = before.on && !afterRestart
          if (!on && d.color.state().filterOn) await d.color.setFilterOn(false)
          await d.color.setMode(before.mode)
          await d.color.setParams(before.params)
          if (on) await d.color.setFilterOn(true)
          return before.on && afterRestart ? t('profiles.note.filterOffAfterRestart') : null
        }
        case 'eye': {
          const before = eyeTokenSchema.parse(token)
          await d.color.setEye({ on: before.on, level: before.level })
          return null
        }
        case 'mic': {
          const before = micTokenSchema.parse(token)
          await d.mic.restoreSettings(before.settings)
          return null
        }
        case 'boost': {
          const { gameId } = boostTokenSchema.parse(token)
          // After a crash the boost puts back its own changes at start-up, from its own record.
          if (afterRestart) return t('profiles.note.boostOwnRestore')
          if (!d.boost.boostOn(gameId)) return t('profiles.note.boostAlreadyBack')
          const r = await d.boost.restoreRunning(gameId)
          if (r.errors.length > 0) throw new Error(r.errors.join('; '))
          return null
        }
        // profaudio: begin
        case 'output': {
          const before = outputTokenSchema.parse(token)
          const list = await d.output.list()
          const back: { role: ProfileOutputRole; id: string }[] = []
          for (const role of PROFILE_OUTPUT_ROLES) {
            const was = before[role]
            if (was === null || list[role] === was) continue
            // Checked for both roles before either is changed: a device that is gone fails the step, nothing half done.
            if (!list.devices.some((x) => x.id === was)) throw new Error(t('profiles.out.err.missingBack', { name: before.name }))
            back.push({ role, id: was })
          }
          for (const b of back) await d.output.setDefault(b.id, b.role)
          return null
        }
        case 'voice': {
          const before = voiceTokenSchema.parse(token)
          await d.voice.setEffects(before.effects)
          // After a restart the voice changer is not running: it is not started by itself.
          if (afterRestart) return before.running ? t('profiles.note.voiceOffAfterRestart') : null
          const running = d.voice.isRunning()
          if (before.running && !running) await d.voice.start()
          if (!before.running && running) await d.voice.stop()
          return null
        }
        case 'volumes': {
          // volmerge: restore-only: a step v2.4.38 applied and left on
          const { gameId } = volumesTokenSchema.parse(token)
          const held = d.mixer.legacyProfileHolds(gameId)
          const r = await d.mixer.legacyProfileRelease(gameId)
          if (r.problems.length > 0) throw new Error(r.problems.join('; '))
          if (!held) return t('profiles.note.volumesAlreadyBack')
          return r.gone > 0 ? t('profiles.note.volumesGone', { count: r.gone }) : null
        }
        // profaudio: end
        case 'obs': // obs: after a restart too: OBS kept running, so what Vizor started is stopped now
          return needObs().profileUndo(obsTokenSchema.parse(token))
        case 'cpu': // corepark: after a restart too: the values stay in the power plan until they are put back
          return needCpu().undo(cpuTokenSchema.parse(token))
        case 'eq': {
          // footeq: after a restart too: vizor.txt stayed on the disk, so the preset from before is written back now
          await needEq().profileRestore(eqTokenSchema.parse(token).before)
          return null
        }
      }
    },

    async current(kind, token): Promise<string | null> {
      if (kind === 'obs') return needObs().profileNow(obsTokenSchema.parse(token)) // obs
      if (kind === 'cpu') return needCpu().current(cpuTokenSchema.parse(token)) // corepark
      const gameId = kind === 'boost' ? boostTokenSchema.parse(token).gameId : null
      // profaudio: begin
      if (kind === 'output' || kind === 'voice' || kind === 'volumes') return codeNowAsync(kind, gameId, kind === 'volumes' ? volumesTokenSchema.parse(token).apps : [])
      // profaudio: end
      return codeNow(kind, gameId)
    }
  }
}

