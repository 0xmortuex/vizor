/**
 * Play from Vizor in the controller: the start steps are applied before the game runs, detection then
 * recognises the prepared game and applies nothing twice, and one exit (or "Undo the preparation")
 * puts everything back once. Also the profile engine's held steps.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AppController, type ControllerUi, type LaunchHooks } from '../src/main/controller'
import { BypassManager } from '../src/main/bypass/manager'
import { GammaController, type GammaRestoreFile } from '../src/main/gamma/controller'
import { HelperConnection } from '../src/main/helper/connection'
import { PingMonitor } from '../src/main/network/monitor'
import { DataStore, upsertGame } from '../src/main/store'
import { identityRamp } from '../src/shared/gamma-curve'
import type { BoostOps, PriorityLevel } from '../src/main/boost/executor'
import type { HelperCommand, HelperResults } from '../src/main/helper/protocol'
import type { ProcessInfo } from '../src/main/processes/list'
import type { Scheduler } from '../src/main/processes/watcher'
import { ProfileEngine, type ProfileBackend } from '../src/main/profiles/engine'
import type { ChangeRecorder } from '../src/main/restore/types'
import { PROFILES_FILE, wantedCode, type ProfileSettings, type ProfileRecordKind } from '../src/shared/profiles'
import { legacyDefaultData } from './legacy-data'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
const tmp = (): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-launch-ctl-'))
  dirs.push(d)
  return d
}

const noopScheduler: Scheduler = { setInterval: () => 1, clearInterval: () => undefined }
const GAME = { name: 'RobloxPlayerBeta.exe', pid: 100 }

function setup(opts: { raisePriority?: boolean } = {}) {
  const dir = tmp()
  const store = DataStore.open(path.join(dir, 'data.json'), () => legacyDefaultData())
  const base = store.get().games[0]
  if (!base) throw new Error('no default game')
  store.update((d) =>
    upsertGame(d, { ...base, gammaPreset: 'light', overlay: false, boost: { ...base.boost, enabled: true, auto: true, closeApps: ['Discord.exe'], powerPlan: 'none', raisePriority: opts.raisePriority ?? false } })
  )
  const log: string[] = []
  let processes: ProcessInfo[] = [{ name: 'Discord.exe', pid: 200 }]
  const helperCalls: string[] = []
  const request = (async (cmd: HelperCommand) => {
    helperCalls.push(cmd.type)
    if (cmd.type === 'winws.start') return { pid: 5000 }
    return { stopped: true }
  }) as <C extends HelperCommand>(c: C) => Promise<HelperResults[C['type']]>
  let ramp = identityRamp()
  let gammaFile: GammaRestoreFile | null = null
  const gamma = new GammaController(
    { read: () => ramp, write: (r) => void (ramp = Uint16Array.from(r)) },
    { load: () => gammaFile, save: (d) => void (gammaFile = d), clear: () => void (gammaFile = null) }
  )
  const boostOps: BoostOps = {
    getProcessPaths: async (pids) => new Map(pids.map((p) => [p, 'C:\\x.exe'])),
    getPriority: (): PriorityLevel => 'normal',
    setPriority: async (pid, l) => void log.push(`priority ${pid} ${l}`),
    setPowerPlan: async (g) => void log.push(`plan ${g}`),
    closeProcess: async (pid) => void log.push(`close ${pid}`),
    suspendProcess: (pid) => void log.push(`suspend ${pid}`),
    resumeProcess: (pid) => void log.push(`resume ${pid}`),
    isAlive: () => true,
    launch: async (p) => void log.push(`launch ${p}`)
  }
  const ui: ControllerUi = { notify: () => undefined, setOverlayVisible: () => undefined, statusChanged: () => undefined, navigate: () => undefined }
  const helper = new HelperConnection({
    safeMode: true,
    isInstalled: async () => false,
    listen: async () => {
      throw new Error('no')
    },
    writeSession: () => undefined,
    removeSession: () => undefined,
    runTask: async () => undefined,
    logPath: 'C:/test/helper.log'
  })
  const hookCalls: string[] = []
  const launch: LaunchHooks = { gameAppeared: (id) => void hookCalls.push(`appeared ${id}`), gameClosed: (id) => void hookCalls.push(`closed ${id}`) }
  const ctl = new AppController({
    store,
    dataDir: dir,
    safeMode: true,
    helper,
    bypass: new BypassManager({ request, profiles: () => ({ profiles: store.get().bypassProfiles, zapretDir: store.get().settings.zapretDir }) }),
    gamma,
    boostOps,
    ping: new PingMonitor({ ping: async () => 5, scheduler: noopScheduler }),
    listProcesses: async () => processes,
    listPowerPlans: async () => [{ guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true }],
    readDns: async () => [],
    scheduler: noopScheduler,
    ownPids: new Set(),
    ui,
    launch
  })
  const tick = async (p: ProcessInfo[]): Promise<void> => {
    processes = p
    await ctl.watcher.tick()
    await new Promise((r) => setTimeout(r, 0))
  }
  return { ctl, log, helperCalls, hookCalls, tick, gameId: base.id }
}

describe('Play: prepared before the game runs', () => {
  it('applies the start steps first; detection then applies nothing twice; one exit restores once', async () => {
    const t = setup()
    await t.ctl.init()
    await t.ctl.prepareLaunch(t.gameId)
    expect(t.ctl.preparedState(t.gameId)).toBe('prepared')
    expect(t.helperCalls.filter((c) => c === 'winws.start')).toHaveLength(1) // bypass
    expect(t.ctl.getStatus().gamma.active).toBe('light')
    expect(t.log).toEqual(['close 200']) // boost: the background app is closed before the game starts
    expect(t.ctl.getStatus().boost.active?.gameId).toBe(t.gameId)

    await t.tick([{ name: 'Discord.exe', pid: 200 }, GAME])
    expect(t.ctl.preparedState(t.gameId)).toBe('running')
    expect(t.hookCalls).toEqual([`appeared ${t.gameId}`])
    expect(t.helperCalls.filter((c) => c === 'winws.start')).toHaveLength(1) // not twice
    expect(t.log).toEqual(['close 200'])
    expect(t.ctl.getStatus().runningGames.map((g) => g.gameId)).toEqual([t.gameId])

    await t.tick([])
    expect(t.ctl.preparedState(t.gameId)).toBeNull()
    expect(t.hookCalls).toEqual([`appeared ${t.gameId}`, `closed ${t.gameId}`])
    expect(t.ctl.getStatus().gamma.active).toBe('off')
    expect(t.ctl.getStatus().boost.active).toBeNull()
    expect(t.helperCalls.filter((c) => c === 'winws.stop')).toHaveLength(1)
  })

  it('"Undo the preparation" puts everything back; a later start of the game is an ordinary one', async () => {
    const t = setup()
    await t.ctl.init()
    await t.ctl.prepareLaunch(t.gameId)
    expect(await t.ctl.undoPreparation(t.gameId)).toEqual([])
    expect(t.ctl.preparedState(t.gameId)).toBeNull()
    expect(t.ctl.getStatus().gamma.active).toBe('off')
    expect(t.ctl.getStatus().boost.active).toBeNull()
    expect(t.helperCalls.filter((c) => c === 'winws.stop')).toHaveLength(1)
    await expect(t.ctl.undoPreparation(t.gameId)).rejects.toThrow(/Nothing is prepared/)

    await t.tick([{ name: 'Discord.exe', pid: 200 }, GAME])
    expect(t.hookCalls).toEqual([]) // not a launch any more
    expect(t.helperCalls.filter((c) => c === 'winws.start')).toHaveLength(2) // the ordinary start
    expect(t.ctl.getStatus().gamma.active).toBe('light')
  })

  it('steps on the game\'s own process wait for the game, then run once', async () => {
    const t = setup({ raisePriority: true })
    await t.ctl.init()
    await t.ctl.prepareLaunch(t.gameId)
    expect(t.log).toEqual([]) // the boost raises the game's priority: it needs the game
    expect(t.ctl.getStatus().gamma.active).toBe('light') // the rest is ready
    await t.tick([{ name: 'Discord.exe', pid: 200 }, GAME])
    expect(t.log.sort()).toEqual(['close 200', 'priority 100 high'])
    await t.tick([{ name: 'Discord.exe', pid: 200 }, GAME])
    expect(t.log).toHaveLength(2)
  })

  it('refuses a game that is already running or already prepared', async () => {
    const t = setup()
    await t.ctl.init()
    await t.ctl.prepareLaunch(t.gameId)
    await expect(t.ctl.prepareLaunch(t.gameId)).rejects.toThrow(/already prepared/)
    await t.tick([GAME])
    await t.tick([])
    await t.tick([GAME])
    await expect(t.ctl.prepareLaunch(t.gameId)).rejects.toThrow(/already running/)
  })

  it('"Undo the preparation" is refused once the game runs (closing it restores)', async () => {
    const t = setup()
    await t.ctl.init()
    await t.ctl.prepareLaunch(t.gameId)
    await t.tick([GAME])
    await expect(t.ctl.undoPreparation(t.gameId)).rejects.toThrow(/running now/)
  })
})

describe('game profile: held steps', () => {
  const recorder: ChangeRecorder = { begin: () => 'j', applied: () => undefined, failed: () => undefined, discard: () => undefined, reverted: () => undefined, amended: () => undefined }
  function engine(): { e: ProfileEngine; calls: string[] } {
    const values: Record<ProfileRecordKind, string> = { resolution: '1920 x 1080', filter: 'filter off', eye: 'eye off', mic: 'preset Natural', output: 'output Speakers', voice: 'voice off', volumes: '', boost: 'boost off', obs: 'obs', cpu: 'cpu unchanged' /* corepark */, eq: 'eq flat' /* footeq */ } // profaudio (volmerge: volumes is a record kind only)
    const calls: string[] = []
    const backend: ProfileBackend = {
      plan: async (kind, p) => ({ already: values[kind] === wantedCode(kind, p), before: values[kind], after: wantedCode(kind, p), afterText: wantedCode(kind, p) }),
      apply: async (kind, p) => {
        const before = values[kind]
        values[kind] = wantedCode(kind, p)
        calls.push(`apply ${kind}`)
        return { before }
      },
      undo: async (kind, token) => {
        values[kind] = String(token['before'])
        calls.push(`undo ${kind}`)
        return null
      },
      current: async (kind) => values[kind]
    }
    const e = new ProfileEngine({ filePath: path.join(tmp(), PROFILES_FILE), backend, recorder, now: () => new Date('2026-12-06T12:00:00Z'), safeMode: true, log: () => undefined, gateSkipped: () => new Set() })
    return { e, calls }
  }
  const p: ProfileSettings = { resolution: { width: 1440, height: 1080 }, filter: null, eye: null, mic: null, output: null, voice: null, boost: 'on' } // profaudio: output, voice
  const A = { id: 'a', name: 'A' }
  const B = { id: 'b', name: 'B' }

  it('applies the held boost once when the game appears, and puts everything back once', async () => {
    const { e, calls } = engine()
    e.set('a', p)
    expect(await e.gameStarted(A, ['boost'])).toMatchObject({ applied: 1 })
    expect(calls).toEqual(['apply resolution'])
    expect(await e.gameAppeared(A, ['boost'])).toMatchObject({ applied: 1 })
    expect(calls).toEqual(['apply resolution', 'apply boost'])
    expect(await e.gameStarted(A)).toBeNull() // detection seeing it again changes nothing
    expect(e.state().active?.steps.map((s) => s.kind)).toEqual(['resolution', 'boost'])
    await e.gameExited(A)
    expect(calls).toEqual(['apply resolution', 'apply boost', 'undo boost', 'undo resolution'])
  })

  it('first game wins: a second game\'s held steps are not applied while the first is on', async () => {
    const { e, calls } = engine()
    e.set('a', p)
    e.set('b', p)
    await e.gameStarted(A)
    expect(await e.gameStarted(B, ['boost'])).toMatchObject({ applied: 0, busyWith: 'A' })
    expect(await e.gameAppeared(B, ['boost'])).toMatchObject({ applied: 0, busyWith: 'A' })
    expect(calls).toEqual(['apply resolution', 'apply boost'])
  })
})
