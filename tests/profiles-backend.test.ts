import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createProfileBackend, type BoostLike, type ColorLike, type MicLike, type MixerLike, type VoiceLike } from '../src/main/profiles/backend'
import { MemoryOutputDeviceBackend } from '../src/main/audio/output-device' // profaudio
import { ProfileEngine } from '../src/main/profiles/engine'
import { MemoryResolutionBackend, ResolutionService } from '../src/main/screen/resolution'
import { NO_RECORDER } from '../src/main/restore/types'
import { MIC_DEFAULT_SETTINGS, type MicSettings } from '../src/shared/mic'
import { emptyProfile, PROFILES_FILE, type ProfileSettings } from '../src/shared/profiles'
import { createDefaultScreenColorFile, lookValues, LOOKS, type ScreenColorFile, type ScreenColorState } from '../src/shared/screen-color'
import type { GameProfile } from '../src/shared/schemas'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-profiles-backend-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

class FakeColor implements ColorLike {
  file: ScreenColorFile = createDefaultScreenColorFile()
  filterOn = false
  state(): ScreenColorState {
    return { file: structuredClone(this.file), filterOn: this.filterOn } as ScreenColorState
  }
  async applyLook(key: (typeof LOOKS)[number]['key']): Promise<ScreenColorState> {
    const look = LOOKS.find((l) => l.key === key)
    if (!look) throw new Error('no look')
    this.file.filter.params = lookValues(look.over)
    this.filterOn = key !== 'normal'
    return this.state()
  }
  async setFilterOn(on: boolean): Promise<ScreenColorState> {
    this.filterOn = on
    return this.state()
  }
  async loadProfile(name: string): Promise<ScreenColorState> {
    const p = this.file.profiles.find((x) => x.name === name)
    if (!p) throw new Error('missing')
    this.file.filter = { mode: p.mode, params: { ...p.params } }
    return this.state()
  }
  async setMode(mode: 'performance' | 'full'): Promise<ScreenColorState> {
    this.file.filter.mode = mode
    return this.state()
  }
  async setParams(patch: Partial<ScreenColorFile['filter']['params']>): Promise<ScreenColorState> {
    this.file.filter.params = { ...this.file.filter.params, ...patch }
    return this.state()
  }
  async setEye(patch: { on?: boolean; level?: number }): Promise<ScreenColorState> {
    this.file.eye = { ...this.file.eye, ...patch }
    return this.state()
  }
}

class FakeMic implements MicLike {
  current: MicSettings = { ...MIC_DEFAULT_SETTINGS, preset: 'Natural', gain: 3 }
  settings(): MicSettings {
    return this.current
  }
  async setPreset(name: 'Natural' | 'Clear' | 'Loud' | 'Broadcast' | 'Max'): Promise<void> {
    this.current = { ...this.current, preset: name, gain: 9 }
  }
  async restoreSettings(saved: MicSettings): Promise<void> {
    this.current = saved
  }
}

class FakeBoost implements BoostLike {
  on = new Set<string>()
  applied: (readonly string[])[] = []
  restoreErrors: string[] = []
  boostOn(gameId: string): boolean {
    return this.on.has(gameId)
  }
  config(): { tweaks: readonly never[] } {
    return { tweaks: [] }
  }
  async apply(gameId: string, tweaks?: readonly string[]): Promise<void> {
    this.applied.push(tweaks ?? [])
    this.on.add(gameId)
  }
  async restoreRunning(gameId: string): Promise<{ errors: string[]; notes: string[] }> {
    if (this.restoreErrors.length === 0) this.on.delete(gameId)
    return { errors: this.restoreErrors, notes: [] }
  }
}

const GAME: GameProfile = {
  id: 'arc',
  name: 'Arc Raiders',
  exe: 'arc.exe',
  bypassProfileId: null,
  boost: { enabled: false, auto: false, closeApps: [], suspendApps: [], raisePriority: true, powerPlan: 'none', relaunchClosed: true },
  gammaPreset: 'off',
  overlay: false
}

function setup(): { engine: () => ProfileEngine; res: MemoryResolutionBackend; resolution: ResolutionService; color: FakeColor; mic: FakeMic; boost: FakeBoost } {
  const res = new MemoryResolutionBackend()
  const resolution = new ResolutionService({ filePath: path.join(dir, 'screen.json'), safeMode: true, backend: res, log: () => undefined })
  const color = new FakeColor()
  const mic = new FakeMic()
  const boost = new FakeBoost()
  // profaudio: the sound steps have their own tests (profiles-audio.test.ts); here they are never chosen
  const unused = (): never => {
    throw new Error('not used in this test')
  }
  const voice: VoiceLike = { isRunning: unused, effects: unused, setPreset: unused, setEffects: unused, start: unused, stop: unused }
  const mixer: MixerLike = { snapshot: unused, profileStarted: unused, profileEnded: unused, profileHolds: unused }
  const backend = createProfileBackend({ resolution, color, mic, boost, output: new MemoryOutputDeviceBackend(), voice, mixer })
  const engine = (): ProfileEngine =>
    new ProfileEngine({ filePath: path.join(dir, PROFILES_FILE), backend, recorder: NO_RECORDER, now: () => new Date(), safeMode: true, log: () => undefined, gateSkipped: () => new Set() })
  return { engine, res, resolution, color, mic, boost }
}

const ref = { id: GAME.id, name: GAME.name }

describe('game profiles through the real services', () => {
  it('switches the resolution (stretched when narrower) and puts the exact earlier size back', async () => {
    const s = setup()
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), resolution: { width: 1440, height: 1080 } })
    await e.gameStarted(ref)
    expect(s.res.calls).toEqual(['set 1440x1080@144 stretch'])
    await e.gameExited(ref)
    expect(s.res.mode).toMatchObject({ width: 1920, height: 1080 })
    expect(e.state().active).toBeNull()
  })

  // refresh: the exact rate and stretch come back, and the Screen page's Go back target is not touched
  it('puts the exact earlier refresh rate back and leaves the Go back target alone', async () => {
    const s = setup()
    s.res.mode = { width: 1920, height: 1080, refreshHz: 60 }
    const svc = s.resolution
    svc.apply({ width: 1280, height: 720 })
    svc.goBack()
    const target = svc.state().previous
    expect(target).toEqual({ width: 1280, height: 720, refreshHz: 60, stretch: true })
    s.res.calls.length = 0
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), resolution: { width: 1440, height: 1080 } })
    await e.gameStarted(ref)
    expect(s.res.calls).toEqual(['set 1440x1080@144 stretch'])
    await e.gameExited(ref)
    expect(s.res.calls.at(-1)).toBe('set 1920x1080@60')
    expect(s.res.mode).toEqual({ width: 1920, height: 1080, refreshHz: 60 })
    expect(svc.state().previous).toEqual(target)
  })

  it('applies a look and puts the earlier filter settings, mode and on/off back', async () => {
    const s = setup()
    s.color.file.filter.mode = 'full'
    s.color.file.filter.params = { ...s.color.file.filter.params, vibrance: 0.3 }
    const earlier = structuredClone(s.color.file.filter)
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), filter: { kind: 'look', look: 'vivid' }, eye: { on: true, level: 70 } })
    await e.gameStarted(ref)
    expect(s.color.filterOn).toBe(true)
    expect(s.color.file.eye).toEqual({ on: true, level: 70 })
    await e.gameExited(ref)
    expect(s.color.filterOn).toBe(false)
    expect(s.color.file.filter).toEqual(earlier)
    expect(s.color.file.eye).toEqual({ on: false, level: 50 })
  })

  it('after a crash the filter settings go back but the filter stays off, with a note', async () => {
    const s = setup()
    s.color.filterOn = true
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), filter: { kind: 'off' } })
    await e.gameStarted(ref)
    expect(s.color.filterOn).toBe(false)
    const r = await s.engine().recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(s.color.filterOn).toBe(false)
    expect(s.engine().state().log.find((l) => l.event === 'recovered')?.detail).toMatch(/stays off/)
  })

  it('fails a saved picture profile that was deleted, with the reason', async () => {
    const s = setup()
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), filter: { kind: 'profile', name: 'Night' } })
    const r = await e.gameStarted(ref)
    expect(r?.failed[0]?.error).toContain('Night')
    expect(e.state().active).toBeNull()
  })

  it('sets the microphone preset and puts the whole earlier settings back', async () => {
    const s = setup()
    const earlier = s.mic.current
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), mic: 'Loud' })
    await e.gameStarted(ref)
    expect(s.mic.current.preset).toBe('Loud')
    await e.gameExited(ref)
    expect(s.mic.current).toEqual(earlier)
  })

  it('boosts with Safe when the game has no boost preset, and restores it; a failed restore is reported', async () => {
    const s = setup()
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), boost: 'on' })
    await e.gameStarted(ref)
    expect(s.boost.applied[0]?.length).toBeGreaterThan(0)
    s.boost.restoreErrors = ['priority could not be set back']
    const problems = await e.gameExited(ref)
    expect(problems[0]).toContain('priority could not be set back')
    s.boost.restoreErrors = []
    await e.retry()
    expect(s.boost.boostOn(GAME.id)).toBe(false)
  })

  it('does not boost again, or restore, when the boost was already on by itself', async () => {
    const s = setup()
    s.boost.on.add(GAME.id)
    const e = s.engine()
    e.set(GAME.id, { ...emptyProfile(), boost: 'on' } satisfies ProfileSettings)
    await e.gameStarted(ref)
    expect(s.boost.applied).toEqual([])
    await e.gameExited(ref)
    expect(s.boost.boostOn(GAME.id)).toBe(true)
  })
})
