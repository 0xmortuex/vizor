/**
 * Start options: the start-mode decision (start at sign-in or by hand × the options), the wait after
 * sign-in on fake timers (and that nothing starts before it ends), the login item's read-back errors,
 * and start-options.json.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyStartOptsPatch,
  createDefaultStartOpts,
  launchedAfterUpdate,
  asksBeforeUninstall,
  asksToQuit,
  launchedAtLogin,
  showWindowAtStart,
  START_AT_LOGIN_ARG,
  START_DELAYS,
  startDelayMs,
  startOptsPatchSchema,
  waitLanguage,
  type LoginWindowMode
} from '../src/shared/startopts'
import { openStartGate, waitBeforeStart, type GateDeps, type WaitActions, type WaitOutcome } from '../src/main/startopts/gate'
import { loginItemOn, setLoginItem, type LoginItemApi } from '../src/main/startopts/login-item'
import { StartOptsService } from '../src/main/startopts/service'

const LOGIN_ARGV = ['C:\\Program Files\\Vizor\\Vizor.exe', START_AT_LOGIN_ARG]
const MANUAL_ARGV = ['C:\\Program Files\\Vizor\\Vizor.exe']

describe('start mode decision', () => {
  it('keeps the login item argument the app has always registered', () => {
    expect(START_AT_LOGIN_ARG).toBe('--minimised')
    expect(launchedAtLogin(LOGIN_ARGV)).toBe(true)
    expect(launchedAtLogin(MANUAL_ARGV)).toBe(false)
  })

  it('recognises the start the installer makes after an update', () => {
    expect(launchedAfterUpdate([...MANUAL_ARGV, '--updated'])).toBe(true)
    expect(launchedAfterUpdate(MANUAL_ARGV)).toBe(false)
    expect(launchedAfterUpdate(LOGIN_ARGV)).toBe(false)
  })

  it('defaults are the behaviour from before the options: hidden at sign-in, no wait', () => {
    const d = createDefaultStartOpts()
    expect(d).toEqual({ version: 1, loginWindow: 'tray', delaySec: 0 })
    expect(startDelayMs(LOGIN_ARGV, d)).toBe(0)
    expect(showWindowAtStart({ atLogin: true, loginWindow: d.loginWindow, openMinimised: false, openedDuringWait: false })).toBe(false)
    expect(showWindowAtStart({ atLogin: false, loginWindow: d.loginWindow, openMinimised: false, openedDuringWait: false })).toBe(true)
    // the older "start minimized" setting still hides a start by hand
    expect(showWindowAtStart({ atLogin: false, loginWindow: d.loginWindow, openMinimised: true, openedDuringWait: false })).toBe(false)
  })

  it('only a start at sign-in waits', () => {
    for (const delaySec of START_DELAYS) {
      expect(startDelayMs(LOGIN_ARGV, { delaySec })).toBe(delaySec * 1000)
      expect(startDelayMs(MANUAL_ARGV, { delaySec })).toBe(0)
    }
  })

  const cases: [atLogin: boolean, loginWindow: LoginWindowMode, openMinimised: boolean, show: boolean][] = [
    [true, 'tray', false, false],
    [true, 'tray', true, false],
    [true, 'window', false, true],
    [true, 'window', true, true], // the start-by-hand option does not apply at sign-in
    [false, 'tray', false, true],
    [false, 'window', false, true],
    [false, 'tray', true, false],
    [false, 'window', true, false] // the sign-in option does not apply to a start by hand
  ]
  it.each(cases)('atLogin=%s loginWindow=%s openMinimised=%s -> show %s', (atLogin, loginWindow, openMinimised, show) => {
    expect(showWindowAtStart({ atLogin, loginWindow, openMinimised, openedDuringWait: false })).toBe(show)
    // asking for the window during the wait always shows it
    expect(showWindowAtStart({ atLogin, loginWindow, openMinimised, openedDuringWait: true })).toBe(true)
  })

  it('patches only known values', () => {
    expect(applyStartOptsPatch(createDefaultStartOpts(), { delaySec: 30 })).toEqual({ version: 1, loginWindow: 'tray', delaySec: 30 })
    expect(applyStartOptsPatch(createDefaultStartOpts(), { loginWindow: 'window' }).loginWindow).toBe('window')
    expect(startOptsPatchSchema.safeParse({ delaySec: 20 }).success).toBe(false)
    expect(startOptsPatchSchema.safeParse({ loginWindow: 'hidden' }).success).toBe(false)
    expect(startOptsPatchSchema.safeParse({ other: true }).success).toBe(false)
  })

  it('the waiting icon speaks the stored language, else the system one', () => {
    expect(waitLanguage({ settings: { language: 'tr' } }, 'en')).toBe('tr')
    expect(waitLanguage({ settings: {} }, 'tr')).toBe('tr')
    expect(waitLanguage({ settings: { language: 'xx' } }, 'en')).toBe('en')
    expect(waitLanguage(null, 'en')).toBe('en')
  })
})

// ---- the wait ------------------------------------------------------------------------------------

interface FakeEnv {
  deps: Omit<GateDeps, 'seconds'>
  shown: number[]
  closed: () => number
  actions: () => WaitActions
  secondInstance: (asksQuit?: boolean) => void
  listeners: () => number
  viewsMade: () => number
}

function fakeEnv(): FakeEnv {
  const shown: number[] = []
  let closed = 0
  let made = 0
  let acts: WaitActions | null = null
  const again = new Set<[() => void, () => void]>()
  return {
    shown,
    closed: () => closed,
    actions: () => {
      if (!acts) throw new Error('no view yet')
      return acts
    },
    secondInstance: (asksQuit = false) => {
      for (const [open, quit] of [...again]) (asksQuit ? quit : open)()
    },
    listeners: () => again.size,
    viewsMade: () => made,
    deps: {
      makeView: (a) => {
        made++
        acts = a
        return { show: (s) => void shown.push(s), close: () => void closed++ }
      },
      listenSecondInstance: (open, quit) => {
        const pair: [() => void, () => void] = [open, quit]
        again.add(pair)
        return () => again.delete(pair)
      },
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
    }
  }
}

describe('the wait after sign-in', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('counts down once a second and opens when the time is up', async () => {
    const env = fakeEnv()
    let outcome: WaitOutcome | null = null
    void openStartGate({ ...env.deps, seconds: 15 }).done.then((o) => (outcome = o))
    expect(env.shown).toEqual([15])
    await vi.advanceTimersByTimeAsync(14_000)
    expect(outcome).toBeNull()
    expect(env.shown.at(-1)).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(outcome).toBe('elapsed')
    expect(env.shown).toEqual([15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
    expect(env.closed()).toBe(1)
    expect(env.listeners()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('"Start now" ends it at once; later clicks change nothing', async () => {
    const env = fakeEnv()
    const gate = openStartGate({ ...env.deps, seconds: 60 })
    await vi.advanceTimersByTimeAsync(5000)
    env.actions().startNow()
    expect(await gate.done).toBe('start-now')
    env.actions().open()
    env.actions().quit()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(await gate.done).toBe('start-now')
    expect(env.closed()).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('"Open Vizor", or opening Vizor again, ends it and asks for the window', async () => {
    const a = fakeEnv()
    const ga = openStartGate({ ...a.deps, seconds: 30 })
    a.actions().open()
    expect(await ga.done).toBe('open')

    const b = fakeEnv()
    const gb = openStartGate({ ...b.deps, seconds: 30 })
    await vi.advanceTimersByTimeAsync(3000)
    b.secondInstance()
    expect(await gb.done).toBe('open')
    expect(b.listeners()).toBe(0)
  })

  it('the uninstaller asking for the quit ends it without starting', async () => {
    const env = fakeEnv()
    const gate = openStartGate({ ...env.deps, seconds: 30 })
    env.secondInstance(true)
    expect(await gate.done).toBe('quit')
    expect(env.listeners()).toBe(0)
  })

  it('"Quit" ends it without starting', async () => {
    const env = fakeEnv()
    const gate = openStartGate({ ...env.deps, seconds: 30 })
    env.actions().quit()
    expect(await gate.done).toBe('quit')
  })

  it('no wait: nothing is shown and no timer is set', async () => {
    const env = fakeEnv()
    expect(await waitBeforeStart(0, env.deps)).toBe('no-wait')
    expect(env.viewsMade()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('refuses a wait that is not a whole number of seconds', () => {
    const env = fakeEnv()
    expect(() => openStartGate({ ...env.deps, seconds: 0 })).toThrow(/whole number/)
    expect(() => openStartGate({ ...env.deps, seconds: 1.5 })).toThrow(/whole number/)
  })
})

describe("the uninstaller's arguments", () => {
  it('each is known by its exact name only', () => {
    expect(asksBeforeUninstall(['Vizor.exe', '--before-uninstall'])).toBe(true)
    expect(asksToQuit(['Vizor.exe', '--quit'])).toBe(true)
    for (const argv of [['Vizor.exe'], ['Vizor.exe', '--before-uninstall=1', '--quit-now', 'quit'], LOGIN_ARGV]) {
      expect(asksBeforeUninstall(argv)).toBe(false)
      expect(asksToQuit(argv)).toBe(false)
    }
  })
})

// ---- the start sequence with fake services -------------------------------------------------------

/**
 * The order of startApp in miniature: the wait first, then the services, then game detection's first
 * scan (controller.init), then the microphone's auto-start. The services are fakes that record when
 * they ran.
 */
function fakeApp(argv: string[], delaySec: 0 | 15 | 30 | 60, env: FakeEnv) {
  const events: string[] = []
  const running = new Set<string>()
  const detected: string[] = []
  let window: boolean | null = null
  const startApp = async (): Promise<void> => {
    events.push('process')
    const wait = await waitBeforeStart(startDelayMs(argv, { delaySec }), env.deps)
    if (wait === 'quit') {
      events.push('quit')
      return
    }
    events.push('services') // data files, helper, network probes, engines
    window = showWindowAtStart({ atLogin: launchedAtLogin(argv), loginWindow: 'tray', openMinimised: false, openedDuringWait: wait === 'open' })
    // controller.init: the first scan sees a game that is already running
    await Promise.resolve()
    detected.push(...running)
    events.push('detection')
    events.push('mic.autoStart')
  }
  return { events, running, detected, startApp, window: () => window }
}

describe('start sequence after the wait', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts nothing heavy during the wait, then detection and the microphone in order', async () => {
    const env = fakeEnv()
    const app = fakeApp(LOGIN_ARGV, 30, env)
    const done = app.startApp()
    await vi.advanceTimersByTimeAsync(10_000)
    app.running.add('cs2.exe') // the game is started during the wait
    await vi.advanceTimersByTimeAsync(19_000)
    expect(app.events).toEqual(['process'])
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(app.events).toEqual(['process', 'services', 'detection', 'mic.autoStart'])
    expect(app.detected).toEqual(['cs2.exe']) // a game already running when the wait ends is detected
    expect(app.window()).toBe(false)
  })

  it('a start by hand never waits, even with a wait set', async () => {
    const env = fakeEnv()
    const app = fakeApp(MANUAL_ARGV, 60, env)
    await app.startApp()
    expect(app.events).toEqual(['process', 'services', 'detection', 'mic.autoStart'])
    expect(env.viewsMade()).toBe(0)
    expect(app.window()).toBe(true)
  })

  it('"Start now" starts everything at once; opening Vizor during the wait shows the window', async () => {
    const a = fakeEnv()
    const appA = fakeApp(LOGIN_ARGV, 60, a)
    const doneA = appA.startApp()
    await vi.advanceTimersByTimeAsync(2000)
    a.actions().startNow()
    await doneA
    expect(appA.events).toEqual(['process', 'services', 'detection', 'mic.autoStart'])
    expect(appA.window()).toBe(false)

    const b = fakeEnv()
    const appB = fakeApp(LOGIN_ARGV, 60, b)
    const doneB = appB.startApp()
    await vi.advanceTimersByTimeAsync(2000)
    b.secondInstance()
    await doneB
    expect(appB.window()).toBe(true)
  })

  it('"Quit" during the wait starts nothing', async () => {
    const env = fakeEnv()
    const app = fakeApp(LOGIN_ARGV, 15, env)
    const done = app.startApp()
    env.actions().quit()
    await done
    expect(app.events).toEqual(['process', 'quit'])
  })
})

// ---- the login item ------------------------------------------------------------------------------

function fakeLoginItems(behaviour: 'ok' | 'ignore' | 'throw'): LoginItemApi & { calls: unknown[] } {
  let on = false
  const calls: unknown[] = []
  return {
    calls,
    getLoginItemSettings: (o) => {
      calls.push(['get', o])
      return { openAtLogin: on }
    },
    setLoginItemSettings: (o) => {
      calls.push(['set', o])
      if (behaviour === 'throw') throw new Error('access denied')
      if (behaviour === 'ok') on = o.openAtLogin
    }
  }
}

describe('start with Windows (login item)', () => {
  it('registers with the same argument as before and reads the result back', () => {
    const api = fakeLoginItems('ok')
    expect(setLoginItem(api, true)).toBe(true)
    expect(loginItemOn(api)).toBe(true)
    expect(api.calls[0]).toEqual(['set', { openAtLogin: true, args: ['--minimised'] }])
    expect(api.calls[1]).toEqual(['get', { args: ['--minimised'] }])
    expect(setLoginItem(api, false)).toBe(false)
  })

  it('raises in words when Windows did not take the change', () => {
    expect(() => setLoginItem(fakeLoginItems('ignore'), true)).toThrow(/did not turn on start with Windows/)
    const api = fakeLoginItems('ok')
    setLoginItem(api, true)
    api.setLoginItemSettings = () => undefined // now Windows ignores changes
    expect(() => setLoginItem(api, false)).toThrow(/did not turn off start with Windows/)
  })

  it('raises when the change itself fails', () => {
    expect(() => setLoginItem(fakeLoginItems('throw'), true)).toThrow(/did not accept the change to start with Windows: access denied/)
  })
})

// ---- start-options.json --------------------------------------------------------------------------

describe('start-options.json', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-startopts-'))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('a missing file is the defaults and is not written until something changes', () => {
    const file = path.join(dir, 'start-options.json')
    const svc = new StartOptsService(file)
    expect(svc.state()).toEqual({ file: createDefaultStartOpts(), loadError: null })
    expect(fs.existsSync(file)).toBe(false)
    svc.update({ delaySec: 15, loginWindow: 'window' })
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ version: 1, loginWindow: 'window', delaySec: 15 })
    expect(StartOptsService.peek(file)).toEqual({ version: 1, loginWindow: 'window', delaySec: 15 })
  })

  it('a broken file means no wait, is never overwritten, and can be reset', () => {
    const file = path.join(dir, 'start-options.json')
    fs.writeFileSync(file, '{ nope')
    const logs: string[] = []
    expect(StartOptsService.peek(file, (l) => logs.push(l))).toEqual(createDefaultStartOpts())
    expect(logs[0]).toMatch(/not valid JSON.*starting without a wait/)
    const svc = new StartOptsService(file)
    expect(svc.state().loadError).toMatch(/not valid JSON/)
    expect(() => svc.update({ delaySec: 30 })).toThrow(/left as it is/)
    expect(fs.readFileSync(file, 'utf8')).toBe('{ nope')
    svc.resetBroken()
    expect(svc.state().loadError).toBeNull()
    expect(fs.readdirSync(dir).some((n) => n.startsWith('start-options.json.broken-'))).toBe(true)
  })
})
