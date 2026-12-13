/** boostui: "Auto boost when a game opens" (src/shared/autoboost.ts) and the advanced boost's start with it. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  advancedStartsByItself,
  autoBoostOf,
  autoBoostSettingsSchema,
  classicStartAction,
  globalAutoFor,
  withAutoBoost,
  withGameSkipped
} from '../src/shared/autoboost'
import { settingsSchema } from '../src/shared/schemas'
import { AdvancedBoostService } from '../src/main/boost2/service'
import { FakeSystem, SCHEME } from './boost2-fakes'
import { legacyDefaultData } from './legacy-data'

const game = (enabled: boolean, auto: boolean) => ({ id: 'g1', boost: { enabled, auto } })

describe('auto boost decisions', () => {
  it('is off when the settings file has no autoBoost (the default)', () => {
    expect(autoBoostOf({})).toEqual({ on: false, skip: [] })
    expect(globalAutoFor({}, 'g1')).toBe(false)
    expect(classicStartAction(game(true, false), {})).toBe('ask')
  })

  it('the global switch starts a set-up game by itself unless the game is left out', () => {
    expect(classicStartAction(game(true, false), { autoBoost: { on: true, skip: [] } })).toBe('apply')
    expect(classicStartAction(game(true, false), { autoBoost: { on: true, skip: ['g1'] } })).toBe('ask')
    expect(classicStartAction(game(true, false), { autoBoost: { on: false, skip: [] } })).toBe('ask')
  })

  it("a game's own auto switch keeps working with the global switch off or the game left out", () => {
    expect(classicStartAction(game(true, true), {})).toBe('apply')
    expect(classicStartAction(game(true, true), { autoBoost: { on: true, skip: ['g1'] } })).toBe('apply')
  })

  it('a game whose classic boost is not set up is never boosted by itself', () => {
    expect(classicStartAction(game(false, false), { autoBoost: { on: true, skip: [] } })).toBe('none')
    expect(classicStartAction(game(false, true), {})).toBe('none')
  })

  it('the advanced boost starts by itself only with tweaks and an auto switch', () => {
    expect(advancedStartsByItself({ auto: false, tweaks: ['x'] }, true)).toBe(true)
    expect(advancedStartsByItself({ auto: true, tweaks: ['x'] }, false)).toBe(true)
    expect(advancedStartsByItself({ auto: false, tweaks: ['x'] }, false)).toBe(false)
    expect(advancedStartsByItself({ auto: true, tweaks: [] }, true)).toBe(false)
  })

  it('switching on/off keeps the opt-outs; opting a game out and back in is exact', () => {
    const a = withGameSkipped({ on: false, skip: [] }, 'g1', true)
    expect(a).toEqual({ on: false, skip: ['g1'] })
    expect(withGameSkipped(a, 'g1', true)).toEqual({ on: false, skip: ['g1'] })
    const b = withAutoBoost(a, true)
    expect(b).toEqual({ on: true, skip: ['g1'] })
    expect(withGameSkipped(b, 'g1', false)).toEqual({ on: true, skip: [] })
  })

  it('the setting is part of the settings file and older files without it still load', () => {
    const s = legacyDefaultData().settings
    expect(settingsSchema.safeParse(s).success).toBe(true)
    expect(settingsSchema.safeParse({ ...s, autoBoost: { on: true, skip: ['roblox'] } }).success).toBe(true)
    expect(autoBoostSettingsSchema.safeParse({ on: 'yes', skip: [] }).success).toBe(false)
  })
})

describe('advanced boost at game start with the global switch', () => {
  const GAME = { id: 'shooter', name: 'Shooter', exe: 'Shooter.exe' }
  let dir: string
  let sys: FakeSystem
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-autoboost-test-'))
    sys = new FakeSystem()
    sys.addProc({ pid: 200, name: 'Shooter.exe', path: 'D:\\Games\\Shooter\\Shooter.exe', priority: 'high' })
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  const service = (globalAuto: boolean): AdvancedBoostService =>
    new AdvancedBoostService({
      dataDir: dir,
      ops: sys.ops(),
      reader: sys.reader(),
      games: () => [GAME],
      ownPids: new Set([999]),
      runningPids: () => [200],
      helperConnected: () => true,
      changed: () => undefined,
      globalAuto: () => globalAuto
    })

  it('applies the tweaks at start when the global switch covers the game, and puts them back at exit', async () => {
    const svc = service(true)
    svc.setConfig('shooter', { tweaks: ['power.minProcessor'] })
    expect(svc.autoInfo(GAME).auto).toBe(true)
    await svc.gameStarted(GAME)
    expect(sys.power.get(`${SCHEME}|minProcessorState`)).toBe(100)
    expect(await svc.gameExited(GAME)).toEqual([])
    expect(sys.power.get(`${SCHEME}|minProcessorState`)).toBe(5)
  })

  it('does nothing at start when neither switch is on', async () => {
    const svc = service(false)
    svc.setConfig('shooter', { tweaks: ['power.minProcessor'] })
    expect(svc.autoInfo(GAME).auto).toBe(false)
    await svc.gameStarted(GAME)
    expect(sys.power.get(`${SCHEME}|minProcessorState`)).toBe(5)
  })
})
