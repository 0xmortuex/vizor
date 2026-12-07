/**
 * cpulimit: "Keep background apps light while playing". Everything runs against in-memory jobs and a fake
 * guard: no real job object is made and no process on this PC is touched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CpuLimitService, failureOf, type HelperCapRoute } from '../src/main/cpulimit/service'
import { JobPool, MemoryJobOps, type MemoryJob, type PoolAssign } from '../src/main/cpulimit/jobs'
import { GUARD_SCRIPT, MemoryGuard } from '../src/main/cpulimit/guard'
import { HelperCpuCaps } from '../src/main/cpulimit/helper-side'
import { sessionHooksWithCpuLimit } from '../src/main/cpulimit/hooks'
import { JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, VIZOR_JOB_LIMIT_FLAGS, rateControlWords, cpuRateFor } from '../src/main/cpulimit/native'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { CAP_DEFAULT, DEFAULT_BROWSERS, planCaps, refusalByName, type PlanContext, type PlanProcess } from '../src/shared/cpulimit'
import type { SessionHooks } from '../src/main/controller'
import type { GameProfile } from '../src/shared/schemas'

// ---- a made-up process table ---------------------------------------------------------------------------

const EXPLORER = 100
const CHROME = 200
const CHROME_R1 = 201
const CHROME_R2 = 202
const DISCORD = 300
const STEAM = 400
const GAME = 500
const GAME_CHILD = 501
const VIZOR = 600
const AUDIODG = 700

function baseTable(): PlanProcess[] {
  return [
    { pid: 4, ppid: 0, name: 'System' },
    { pid: EXPLORER, ppid: 50, name: 'explorer.exe' },
    { pid: CHROME, ppid: EXPLORER, name: 'chrome.exe' },
    { pid: CHROME_R1, ppid: CHROME, name: 'chrome.exe' },
    { pid: CHROME_R2, ppid: CHROME, name: 'chrome.exe' },
    { pid: DISCORD, ppid: EXPLORER, name: 'Discord.exe' },
    { pid: STEAM, ppid: EXPLORER, name: 'steam.exe' },
    { pid: GAME, ppid: STEAM, name: 'Game.exe' },
    { pid: GAME_CHILD, ppid: GAME, name: 'CrashHandler.exe' },
    { pid: VIZOR, ppid: EXPLORER, name: 'Vizor.exe' },
    { pid: AUDIODG, ppid: 60, name: 'audiodg.exe' }
  ]
}

/** Every process started in PID order (a smaller PID started earlier), unless overridden. */
function ctxFor(over: Partial<PlanContext> = {}, times: Map<number, number> = new Map()): PlanContext {
  return {
    runningGameExes: ['Game.exe'],
    libraryExes: ['Game.exe'],
    neverTouch: [],
    ownPids: new Set([VIZOR]),
    createdAt: (pid) => times.get(pid) ?? pid,
    ...over
  }
}

describe('planCaps (pure)', () => {
  it('caps a listed program and the processes it started', () => {
    const p = planCaps([{ exe: 'chrome.exe', percent: 20 }], baseTable(), ctxFor())
    expect(p.apps[0]).toMatchObject({ exe: 'chrome.exe', percent: 20, refused: null, running: true })
    expect(p.apps[0]?.pids.sort()).toEqual([CHROME, CHROME_R1, CHROME_R2])
  })

  it('never caps the game or anything it started, and lists them for the in-job check', () => {
    const table = [...baseTable(), { pid: 510, ppid: GAME, name: 'chrome.exe' }] // the game opened a browser window
    const p = planCaps([{ exe: 'chrome.exe', percent: 20 }], table, ctxFor())
    expect(p.apps[0]?.pids).not.toContain(510)
    expect(p.gamePids.sort()).toEqual([GAME, GAME_CHILD, 510])
  })

  it('refuses the program that started the game (capping it would cap the game when it starts again)', () => {
    const p = planCaps([{ exe: 'steam.exe', percent: 20 }], baseTable(), ctxFor())
    expect(p.apps[0]).toMatchObject({ refused: 'starts-game', pids: [] })
  })

  it('refuses protected programs, games of the library and the never-touch list', () => {
    const apps = [
      { exe: 'audiodg.exe', percent: 20 },
      { exe: 'Vizor.exe', percent: 20 },
      { exe: 'vizor-voice-engine.exe', percent: 20 },
      { exe: 'EasyAntiCheat.exe', percent: 20 },
      { exe: 'Other.exe', percent: 20 },
      { exe: 'Discord.exe', percent: 20 }
    ]
    const p = planCaps(apps, baseTable(), ctxFor({ libraryExes: ['Game.exe', 'Other.exe'], neverTouch: [{ name: 'Discord', exe: 'discord.exe', startupId: null, added: '2026-12-07' }] }))
    expect(p.apps.map((a) => a.refused)).toEqual(['protected', 'protected', 'protected', 'protected', 'game', 'never-touch'])
    expect(p.apps.every((a) => a.pids.length === 0)).toBe(true)
  })

  it('leaves out Vizor itself and protected children even under a listed program', () => {
    const table = [...baseTable(), { pid: 210, ppid: CHROME, name: 'conhost.exe' }, { pid: 211, ppid: CHROME, name: 'helper.exe' }]
    const p = planCaps([{ exe: 'chrome.exe', percent: 20 }], table, ctxFor({ ownPids: new Set([VIZOR, 211]) }))
    expect(p.apps[0]?.pids).not.toContain(210)
    expect(p.apps[0]?.pids).not.toContain(211)
  })

  it('does not follow a reused PID: a "child" older than its parent is not capped', () => {
    const table = [...baseTable(), { pid: 220, ppid: CHROME, name: 'notepad.exe' }]
    const times = new Map([[220, 1]]) // started long before chrome.exe (PID 200): its parent was another process
    const p = planCaps([{ exe: 'chrome.exe', percent: 20 }], table, ctxFor({}, times))
    expect(p.apps[0]?.pids).not.toContain(220)
  })

  it('a child with another listed name belongs to that program', () => {
    const table = [...baseTable(), { pid: 230, ppid: DISCORD, name: 'chrome.exe' }]
    const p = planCaps(
      [
        { exe: 'Discord.exe', percent: 30 },
        { exe: 'chrome.exe', percent: 20 }
      ],
      table,
      ctxFor()
    )
    expect(p.apps[0]?.pids).toEqual([DISCORD])
    expect(p.apps[1]?.pids).toContain(230)
  })

  it('a program that is not running is planned with no PIDs', () => {
    const p = planCaps([{ exe: 'obs64.exe', percent: 40 }], baseTable(), ctxFor())
    expect(p.apps[0]).toMatchObject({ running: false, pids: [], refused: null })
  })

  it('refusalByName works without a process table (used when the list is saved)', () => {
    expect(refusalByName('AudioDG.exe', [], [])).toBe('protected')
    expect(refusalByName('game.EXE', ['Game.exe'], [])).toBe('game')
    expect(refusalByName('chrome.exe', ['Game.exe'], [])).toBeNull()
  })
})

describe('the job calls', () => {
  it('never set KILL_ON_JOB_CLOSE: closing a job must never end a program', () => {
    expect(VIZOR_JOB_LIMIT_FLAGS & JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE).toBe(0)
  })

  it('a hard cap in 1/100 %, and all zero for "no cap"', () => {
    expect(rateControlWords(20)).toEqual([0x1 | 0x4, 2000])
    expect(rateControlWords(null)).toEqual([0, 0])
    expect(() => cpuRateFor(0)).toThrow()
    expect(() => cpuRateFor(101)).toThrow()
  })

  it('the guard turns every cap it holds off and ends nothing', () => {
    expect(GUARD_SCRIPT).toContain('SetInformationJobObject($held[$k], 15, [uint32[]](0, 0), 8)')
    expect(GUARD_SCRIPT).not.toMatch(/TerminateProcess|Stop-Process|TerminateJobObject/i)
    // A clean end (nothing held) writes nothing to the guard log.
    expect(GUARD_SCRIPT).toContain('if ($held.Count -eq 0) { exit 0 }')
  })

  it('classifies failed assigns in plain categories', () => {
    expect(failureOf({ ok: false, step: 'open', code: 87 })).toBeNull()
    expect(failureOf({ ok: false, step: 'open', code: 5 })).toEqual({ reason: 'needs-admin', code: 5 })
    expect(failureOf({ ok: false, step: 'assign', code: 5 })).toEqual({ reason: 'other-job', code: 5 })
    expect(failureOf({ ok: false, step: 'assign', code: 1450 })).toEqual({ reason: 'error', code: 1450 })
  })
})

describe('JobPool', () => {
  it('a process another job holds gets an empty job of its own with the same cap', async () => {
    const ops = new MemoryJobOps()
    const guard = new MemoryGuard<MemoryJob>()
    await guard.start()
    const pool = new JobPool(ops, guard)
    ops.inOtherJob.add(CHROME_R1)
    expect(await pool.assign('chrome.exe', 20, CHROME)).toEqual({ ok: true, route: 'app', already: false })
    expect(await pool.assign('chrome.exe', 20, CHROME_R1)).toEqual({ ok: true, route: 'own-job', already: false })
    expect(ops.capOf(CHROME_R1)).toBe(20)
    expect(guard.held.size).toBe(2)
    expect(await pool.release('chrome.exe')).toEqual([])
    expect(ops.capOf(CHROME)).toBeNull()
    expect(ops.capOf(CHROME_R1)).toBeNull()
    expect(ops.jobs.every((j) => j.closed)).toBe(true)
    expect(guard.held.size).toBe(0)
  })

  it('reports a job that does not allow nesting, and leaves no job behind', async () => {
    const ops = new MemoryJobOps()
    const guard = new MemoryGuard<MemoryJob>()
    await guard.start()
    const pool = new JobPool(ops, guard)
    ops.noNesting.add(CHROME_R2)
    await pool.assign('chrome.exe', 20, CHROME)
    expect(await pool.assign('chrome.exe', 20, CHROME_R2)).toEqual({ ok: false, step: 'assign', code: 5 })
    expect(ops.jobs.filter((j) => !j.closed)).toHaveLength(1)
    expect(guard.held.size).toBe(1)
  })

  it('makes no job when the guard does not take it', async () => {
    const ops = new MemoryJobOps()
    const guard = new MemoryGuard<MemoryJob>() // not started
    const pool = new JobPool(ops, guard)
    await expect(pool.assign('chrome.exe', 20, CHROME)).rejects.toThrow(/guard/)
    expect(ops.capOf(CHROME)).toBeNull()
    expect(ops.jobs.every((j) => j.closed && j.percent === null)).toBe(true)
  })
})

// ---- the service ---------------------------------------------------------------------------------------

let dir: string
let ops: MemoryJobOps
let guard: MemoryGuard<MemoryJob>
let table: PlanProcess[]
let reports: string[]
let guardLog: string | null
let library: string[]

const game = { id: 'g1', name: 'The Game', exe: 'Game.exe' }

function service(helper: HelperCapRoute | null = null, file = path.join(dir, 'cpulimit.json')): CpuLimitService {
  return new CpuLimitService({
    filePath: file,
    safeMode: false,
    pool: new JobPool(ops, guard),
    guard,
    helper,
    processes: () => table,
    createdAt: (pid) => pid,
    libraryExes: () => library,
    neverTouch: () => [],
    ownPids: () => new Set([VIZOR]),
    readGuardLog: () => guardLog,
    now: () => new Date('2026-12-07T10:00:00Z'),
    log: () => undefined,
    report: (m) => reports.push(m),
    pollMs: 0
  })
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-cpulimit-'))
  ops = new MemoryJobOps()
  guard = new MemoryGuard<MemoryJob>()
  table = baseTable()
  reports = []
  guardLog = null
  library = ['Game.exe']
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('CpuLimitService', () => {
  it('is off by default and then changes nothing when a game starts', async () => {
    const svc = service()
    expect(svc.snapshot().settings).toEqual({ enabled: false, apps: [] })
    await svc.gameStarted(game)
    expect(ops.jobs).toHaveLength(0)
    expect(guard.running).toBe(false)
  })

  it('turning it on with an empty list starts with the browsers at the default cap', async () => {
    const svc = service()
    const s = await svc.setSettings({ enabled: true })
    expect(s.settings.apps.map((a) => a.exe)).toEqual([...DEFAULT_BROWSERS])
    expect(s.settings.apps.every((a) => a.percent === CAP_DEFAULT)).toBe(true)
  })

  it('caps the listed programs while a game runs (guard first), never the game, and lifts on game end', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }, { exe: 'Discord.exe', percent: 30 }] })
    await svc.gameStarted(game)
    expect(guard.running).toBe(true)
    expect(ops.capOf(CHROME)).toBe(20)
    expect(ops.capOf(CHROME_R1)).toBe(20)
    expect(ops.capOf(DISCORD)).toBe(30)
    for (const pid of [GAME, GAME_CHILD, VIZOR, AUDIODG, STEAM, EXPLORER]) expect(ops.capOf(pid)).toBeNull()
    // Every job was held by the guard before anything went in.
    for (const j of ops.jobs) expect(guard.held.has(j)).toBe(true)
    const snap = svc.snapshot()
    expect(snap.active).toBe(true)
    expect(snap.apps.find((a) => a.exe === 'chrome.exe')).toMatchObject({ state: 'capped', capped: 3 })
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'cpulimit.json'), 'utf8')).active).toMatchObject({ gameName: 'The Game', guardPid: 4242 })

    expect(await svc.gameExited(game)).toEqual([])
    expect(ops.capOf(CHROME)).toBeNull()
    expect(ops.capOf(DISCORD)).toBeNull()
    expect(ops.jobs.every((j) => j.closed)).toBe(true)
    expect(guard.running).toBe(false)
    expect(svc.snapshot().active).toBe(false)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'cpulimit.json'), 'utf8')).active).toBeNull()
  })

  it('adds processes that start during the session on the next pass', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }, { exe: 'obs64.exe', percent: 40 }] })
    await svc.gameStarted(game)
    expect(svc.snapshot().apps.find((a) => a.exe === 'obs64.exe')?.state).toBe('not-running')
    table = [...table, { pid: 800, ppid: EXPLORER, name: 'obs64.exe' }, { pid: 203, ppid: CHROME, name: 'chrome.exe' }]
    await svc.tick()
    expect(ops.capOf(800)).toBe(40)
    expect(ops.capOf(203)).toBe(20)
    // A process that exited is forgotten.
    table = table.filter((p) => p.pid !== CHROME_R2)
    await svc.tick()
    expect(svc.snapshot().apps.find((a) => a.exe === 'chrome.exe')?.capped).toBe(3)
  })

  it('waits for the last game: a second game keeps the caps on', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    library = ['Game.exe', 'Other.exe']
    await svc.gameStarted(game)
    await svc.gameStarted({ id: 'g2', name: 'Other', exe: 'Other.exe' })
    await svc.gameExited(game)
    expect(ops.capOf(CHROME)).toBe(20)
    await svc.gameExited({ id: 'g2', name: 'Other', exe: 'Other.exe' })
    expect(ops.capOf(CHROME)).toBeNull()
  })

  it('shows per program what could not be capped, and reports each reason once', async () => {
    const svc = service()
    ops.openCode.set(CHROME_R1, 5) // runs as administrator, no helper
    ops.noNesting.add(CHROME_R2) // locked in the program's own job
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await svc.gameStarted(game)
    const st = svc.snapshot().apps[0]
    expect(st?.state).toBe('partly')
    expect(st?.capped).toBe(1)
    expect(st?.failures).toEqual(
      expect.arrayContaining([
        { reason: 'needs-admin', count: 1, code: 5 },
        { reason: 'other-job', count: 1, code: 5 }
      ])
    )
    expect(reports).toHaveLength(2)
    expect(reports.some((r) => /administrator/.test(r) && /admin helper/.test(r))).toBe(true)
    await svc.tick()
    expect(reports).toHaveLength(2) // not again on every pass
    expect(svc.snapshot().log.some((l) => l.event === 'failed')).toBe(true)
  })

  it('a process that exited before it could be opened is not a failure', async () => {
    const svc = service()
    ops.openCode.set(CHROME_R1, 87)
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await svc.gameStarted(game)
    expect(svc.snapshot().apps[0]).toMatchObject({ state: 'capped', capped: 2, failures: [] })
    expect(reports).toEqual([])
  })

  it('goes through the admin helper for a process Vizor can not open, and releases there too', async () => {
    const calls: string[] = []
    const helper: HelperCapRoute = {
      available: () => true,
      assign: async (exe, percent, pid): Promise<PoolAssign> => {
        calls.push(`assign ${exe} ${percent} ${pid}`)
        return { ok: true, route: 'app', already: false }
      },
      release: async (exe) => {
        calls.push(`release ${exe ?? 'all'}`)
        return []
      }
    }
    const svc = service(helper)
    ops.openCode.set(DISCORD, 5)
    await svc.setSettings({ enabled: true, apps: [{ exe: 'Discord.exe', percent: 25 }] })
    await svc.gameStarted(game)
    expect(svc.snapshot().apps[0]).toMatchObject({ state: 'capped', capped: 1, viaHelper: 1 })
    await svc.gameExited(game)
    expect(calls).toEqual([`assign Discord.exe 25 ${DISCORD}`, 'release all'])
  })

  it('takes the cap off a program at once when a game process turns up inside its job', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'Discord.exe', percent: 20 }] })
    await svc.gameStarted(game)
    expect(ops.capOf(DISCORD)).toBe(20)
    // Discord started a helper that started a second copy of the game, and the helper exited: no parent link is
    // left to see, but Windows put the game in Discord's job.
    table = [...table, { pid: 900, ppid: 899, name: 'Game.exe' }]
    ops.spawnChild(DISCORD, 900)
    await svc.tick()
    expect(ops.capOf(900)).toBeNull()
    expect(ops.capOf(DISCORD)).toBeNull()
    expect(svc.snapshot().apps[0]?.state).toBe('released')
    expect(reports.some((r) => /Discord\.exe/.test(r))).toBe(true)
    await svc.tick()
    expect(ops.capOf(DISCORD)).toBeNull() // stays off for the rest of the game
  })

  it('turning it off during a game lifts every cap now', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await svc.gameStarted(game)
    await svc.setSettings({ enabled: false })
    expect(ops.capOf(CHROME)).toBeNull()
    expect(guard.running).toBe(false)
  })

  it('a new percentage or a removed program takes effect during the game', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }, { exe: 'Discord.exe', percent: 20 }] })
    await svc.gameStarted(game)
    await svc.setSettings({ apps: [{ exe: 'chrome.exe', percent: 50 }] })
    expect(ops.capOf(CHROME)).toBe(50)
    expect(ops.capOf(DISCORD)).toBeNull()
  })

  it('turning it on while a game runs caps right away', async () => {
    const svc = service()
    await svc.setSettings({ apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await svc.gameStarted(game)
    expect(ops.capOf(CHROME)).toBeNull()
    await svc.setSettings({ enabled: true })
    expect(ops.capOf(CHROME)).toBe(20)
  })

  it('caps nothing when the guard can not start, and says why', async () => {
    const svc = service()
    guard.failStart = 'powershell.exe is blocked'
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await expect(svc.gameStarted(game)).rejects.toThrow(/guard process .*powershell\.exe is blocked/)
    expect(ops.jobs).toHaveLength(0)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'cpulimit.json'), 'utf8')).active).toBeNull()
  })

  it('takes every cap off when the guard goes away during the game', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await svc.gameStarted(game)
    guard.kill()
    await svc.tick() // the queue runs the guard-lost work first
    await new Promise((r) => setTimeout(r, 0))
    expect(ops.capOf(CHROME)).toBeNull()
    expect(svc.snapshot().active).toBe(false)
    expect(reports.some((r) => /guard process stopped/.test(r))).toBe(true)
  })

  it('refuses to list protected programs, games and duplicates', async () => {
    const svc = service()
    await expect(svc.setSettings({ apps: [{ exe: 'audiodg.exe', percent: 20 }] })).rejects.toThrow(/never limits/)
    await expect(svc.setSettings({ apps: [{ exe: 'game.exe', percent: 20 }] })).rejects.toThrow(/one of your games/)
    await expect(svc.setSettings({ apps: [{ exe: 'a.exe', percent: 20 }, { exe: 'A.exe', percent: 30 }] })).rejects.toThrow(/twice/)
    await expect(svc.setSettings({ apps: [{ exe: 'a.exe', percent: 95 }] })).rejects.toThrow()
    await expect(svc.setSettings({ apps: [{ exe: 'a.exe', percent: 4 }] })).rejects.toThrow()
  })

  it('quitting lifts the caps', async () => {
    const svc = service()
    await svc.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await svc.gameStarted(game)
    expect(await svc.shutdown()).toEqual([])
    expect(ops.capOf(CHROME)).toBeNull()
  })

  it('at start-up after a crash: says the guard took the caps off, from its log', async () => {
    const file = path.join(dir, 'cpulimit.json')
    const first = service(null, file)
    await first.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await first.gameStarted(game) // ... and Vizor stops here without lifting
    guardLog = '2026-12-07T10:05:00.0000000+03:00 guard 4242: lifted 1 failed 0\n'
    const second = service(null, file)
    expect(await second.recoverOnStartup()).toEqual([])
    expect(second.snapshot().stoppedNote).toMatch(/guard process took the limits off/)
    expect(second.snapshot().log[0]?.event).toBe('stopped-while-on')
  })

  it('at start-up after a crash without a guard line: tells the person to restart the programs', async () => {
    const file = path.join(dir, 'cpulimit.json')
    const first = service(null, file)
    await first.setSettings({ enabled: true, apps: [{ exe: 'chrome.exe', percent: 20 }] })
    await first.gameStarted(game)
    const second = service(null, file)
    const out = await second.recoverOnStartup()
    expect(out).toHaveLength(1)
    expect(out[0]).toMatch(/close and reopen it/)
    expect(await second.recoverOnStartup()).toEqual([]) // said once
  })
})

describe('session hooks', () => {
  it('runs the inner hooks first and reports a failure', async () => {
    const order: string[] = []
    const inner = { recoverOnStartup: () => undefined, gameStarted: () => order.push('inner'), gameApplied: () => undefined, gameExited: () => order.push('inner-exit'), shutdown: () => undefined } as unknown as SessionHooks
    const got: string[] = []
    const hooks = sessionHooksWithCpuLimit(
      inner,
      {
        gameStarted: async () => {
          order.push('cpu')
          throw new Error('no guard')
        },
        gameExited: async () => ['left on']
      },
      (m) => got.push(m)
    )
    const profile = { id: 'g1', name: 'The Game', exe: 'Game.exe' } as GameProfile
    hooks.gameStarted(profile, {} as never)
    hooks.gameExited(profile, {} as never, [])
    await new Promise((r) => setTimeout(r, 0))
    expect(order).toEqual(['inner', 'cpu', 'inner-exit'])
    expect(got).toEqual(['no guard', 'left on'])
  })
})

describe('the admin helper side', () => {
  it('accepts only checked commands', () => {
    expect(helperCommandSchema.safeParse({ type: 'cpulimit.assign', exe: 'chrome.exe', percent: 20, pid: 1234 }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'cpulimit.assign', exe: 'chrome.exe', percent: 100, pid: 1234 }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'cpulimit.assign', exe: 'C:\\x\\chrome.exe', percent: 20, pid: 1234 }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'cpulimit.assign', exe: 'chrome.exe', percent: 20, pid: 4 }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'cpulimit.release', exe: null }).success).toBe(true)
  })

  it('refuses protected programs and PIDs that are protected, and turns everything off on release', async () => {
    const hops = new MemoryJobOps()
    const names = new Map<number, string>([
      [CHROME, 'chrome.exe'],
      [AUDIODG, 'audiodg.exe']
    ])
    const caps = new HelperCpuCaps(hops, (pid) => names.get(pid) ?? null)
    await expect(caps.assign('audiodg.exe', 20, AUDIODG)).rejects.toThrow(/never capped/)
    await expect(caps.assign('chrome.exe', 20, AUDIODG)).rejects.toThrow(/audiodg/)
    expect(await caps.assign('chrome.exe', 20, 999)).toEqual({ ok: false, step: 'open', code: 87 })
    expect(await caps.assign('chrome.exe', 20, CHROME)).toMatchObject({ ok: true })
    expect(hops.capOf(CHROME)).toBe(20)
    expect(await caps.release(null)).toEqual({ problems: [] })
    expect(hops.capOf(CHROME)).toBeNull()
  })
})
