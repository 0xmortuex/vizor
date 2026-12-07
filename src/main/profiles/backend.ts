/**
 * How a game profile reaches the features that own each setting. Every step calls the existing
 * service (resolution, picture filter, eye protection, microphone, advanced boost); none
 * of the logic of those features is repeated here. The services are narrow interfaces, so tests pass
 * fakes and the real classes fit.
 */
import { z } from 'zod'
import { PRESETS, type TweakId } from '../../shared/boost2'
import { micSettingsSchema, type MicPresetName, type MicSettings } from '../../shared/mic'
import { wantedCode, type ProfileSettings, type ProfileStepKind } from '../../shared/profiles'
import type { ExactMode, ScreenState, Size } from '../../shared/screen'
import { currentLook, filterModeSchema, filterParamsSchema, type FilterMode, type FilterParams, type LookKey, type ScreenColorState } from '../../shared/screen-color'
import type { RestoreResult } from '../../shared/types'
import { obsTokenSchema, type ObsToken, type ProfileObs } from '../../shared/obs' // obs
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

// obs: begin
/** OBS through obs-websocket (src/main/obs/service.ts): only what Vizor started is put back. */
export interface ObsLike {
  profilePlan(o: ProfileObs): Promise<{ before: string; already: boolean }>
  profileApply(o: ProfileObs): Promise<ObsToken>
  profileUndo(token: ObsToken): Promise<string | null>
  profileNow(token: ObsToken): string
}
// obs: end

export interface ProfileBackendDeps {
  resolution: ResolutionLike
  color: ColorLike
  mic: MicLike
  boost: BoostLike
  obs?: ObsLike // obs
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
      case 'obs': // obs: read through the OBS service (plan/current), never here
        return ''
    }
  }
  // obs: begin
  const needObs = (): ObsLike => {
    if (!d.obs) throw new Error(t('obs.err.notReady'))
    return d.obs
  }
  // obs: end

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
      case 'obs': // obs
        return p.obs ? [p.obs.start === 'record' ? t('obs.profile.startRecord') : p.obs.start === 'replay' ? t('obs.profile.startReplay') : null, p.obs.scene !== null ? t('obs.profile.sceneValue', { scene: p.obs.scene }) : null].filter((x) => x !== null).join(', ') : ''
    }
  }

  return {
    async plan(kind, p, game): Promise<StepPlan> {
      const after = wantedCode(kind, p)
      const afterText = wordsFor(kind, p)
      // A choice that can no longer be done is a failure with the reason, not a quiet skip.
      if (kind === 'filter' && p.filter?.kind === 'profile') {
        const name = p.filter.name
        if (!d.color.state().file.profiles.some((x) => x.name === name)) throw new Error(t('profiles.err.filterProfileGone', { name }))
      }
      // obs: begin
      if (kind === 'obs') {
        if (!p.obs) throw new Error('no OBS choice')
        const r = await needObs().profilePlan(p.obs)
        return { already: r.already, before: r.before, after, afterText }
      }
      // obs: end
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

    async apply(kind, p, game): Promise<Record<string, unknown>> {
      switch (kind) {
        case 'resolution': {
          const before = d.resolution.exactNow()
          d.resolution.apply(p.resolution as Size, { remember: false })
          return { ...before }
        }
        case 'filter': {
          const s = d.color.state()
          const token = { on: s.filterOn, mode: s.file.filter.mode, params: { ...s.file.filter.params } }
          const f = p.filter
          if (!f) throw new Error('no filter choice')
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
          await d.color.setEye(e.on ? { on: true, level: e.level } : { on: false })
          return token
        }
        case 'mic': {
          const token = { settings: { ...d.mic.settings() } }
          if (!p.mic) throw new Error('no microphone choice')
          await d.mic.setPreset(p.mic)
          return token
        }
        case 'boost': {
          const tweaks = d.boost.config(game.id).tweaks
          // The Games page boosts with Safe when no preset was chosen; a profile does the same.
          await d.boost.apply(game.id, tweaks.length > 0 ? tweaks : (PRESETS.find((x) => x.id === 'safe')?.tweaks ?? []))
          return { gameId: game.id }
        }
        case 'obs': {
          // obs
          if (!p.obs) throw new Error('no OBS choice')
          return { ...(await needObs().profileApply(p.obs)) }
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
        case 'obs': // obs: after a restart too: OBS kept running, so what Vizor started is stopped now
          return needObs().profileUndo(obsTokenSchema.parse(token))
      }
    },

    async current(kind, token): Promise<string | null> {
      if (kind === 'obs') return needObs().profileNow(obsTokenSchema.parse(token)) // obs
      const gameId = kind === 'boost' ? boostTokenSchema.parse(token).gameId : null
      return codeNow(kind, gameId)
    }
  }
}

