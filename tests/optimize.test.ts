/**
 * "Optimize my PC": which items the plan offers and when, apply order, undo in reverse order through
 * the restore layer, and a failed item that is shown while the rest still run.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildOptimizePlan, powerState, presetState, SAFE_TWEAKS, SAFE_MODE_POWER_PLANS, type GameLike, type PlanInput } from '../src/main/optimize/plan'
import { OptimizeService, memoryGameSettings, optimizeOwner, type GameSettings } from '../src/main/optimize/service'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { startupOwner } from '../src/main/restore/owners'
import { StartupService, type StartupRegistry, type StartupScan } from '../src/main/extras/startup'
import type { TweakId } from '../src/shared/boost2'
import type { DoctorCheck } from '../src/shared/doctor'
import type { StartupEntry, StartupList } from '../src/shared/extras'
import { inApplyOrder, runCounts, undoQueue } from '../src/shared/optimize'
import type { BoostConfig } from '../src/shared/schemas'

const boost = (over: Partial<BoostConfig> = {}): BoostConfig => ({
  enabled: false,
  auto: false,
  closeApps: [],
  suspendApps: [],
  raisePriority: false,
  powerPlan: 'none',
  relaunchClosed: false,
  ...over
})

const entry = (over: Partial<StartupEntry>): StartupEntry => ({
  id: 'hkcu-run:Steam',
  source: 'hkcu-run',
  name: 'Steam',
  command: 'steam.exe',
  path: 'C:\\steam.exe',
  publisher: null,
  enabled: true,
  canChange: true,
  readOnlyReason: null,
  impact: 'high',
  impactNote: 'Game launcher.',
  isSelf: false,
  ...over
})

const check = (id: string, status: DoctorCheck['status'], detail = `${id} detail`): DoctorCheck => ({ id, group: 'system', title: id, status, detail, todo: null })

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    id: 'p1',
    at: '2026-12-06T10:00:00.000Z',
    games: [{ id: 'g1', name: 'Arc', boost: boost() }],
    tweaksOf: () => [],
    plans: SAFE_MODE_POWER_PLANS,
    startup: { entries: [], changes: [], problems: [], safeMode: false },
    doctor: [],
    helperConnected: true,
    problems: [],
    safeMode: false,
    ...over
  }
}

describe('buildOptimizePlan', () => {
  it('offers the power plan and the Safe preset for a game that has neither', () => {
    const p = buildOptimizePlan(input())
    expect(p.items.map((i) => i.id)).toEqual(['powerPlan:g1', 'boostPreset:g1'])
    expect(p.items.every((i) => i.recommended)).toBe(true)
    const power = p.items[0]
    expect(power?.before).toBe(powerState(false, 'none'))
    expect(power?.after).toBe(powerState(true, 'high'))
    expect(p.items[1]?.after).toBe(presetState(true, SAFE_TWEAKS))
    expect(p.gameCount).toBe(1)
  })

  it('leaves a game whose boost already switches the plan, and one that already has advanced tweaks', () => {
    const p = buildOptimizePlan(
      input({
        games: [{ id: 'g1', name: 'Arc', boost: boost({ enabled: true, powerPlan: 'ultimate' }) }],
        tweaksOf: () => ['bg.ecoQos'] as TweakId[]
      })
    )
    expect(p.items).toEqual([])
    expect(p.skipped.map((s) => s.kind).sort()).toEqual(['boostPreset', 'powerPlan'])
  })

  it('turns on the boost for a game whose boost is off although its plan choice is set', () => {
    const p = buildOptimizePlan(input({ games: [{ id: 'g1', name: 'Arc', boost: boost({ powerPlan: 'ultimate' }) }] }))
    expect(p.items.find((i) => i.kind === 'powerPlan')?.after).toBe(powerState(true, 'ultimate'))
  })

  it('offers no power item when this PC has no High performance plan, and says why', () => {
    const p = buildOptimizePlan(input({ plans: [{ guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true }] }))
    expect(p.items.some((i) => i.kind === 'powerPlan')).toBe(false)
    expect(p.skipped.find((s) => s.kind === 'powerPlan')?.reason).toBeTruthy()
  })

  it('offers no power item when the plans could not be read (the problem is kept)', () => {
    const p = buildOptimizePlan(input({ plans: null, problems: ['Could not read the power plans: boom'] }))
    expect(p.items.some((i) => i.kind === 'powerPlan')).toBe(false)
    expect(p.problems).toEqual(['Could not read the power plans: boom'])
  })

  it('marks items that need the admin helper only when it is not connected', () => {
    const off = buildOptimizePlan(input({ helperConnected: false }))
    expect(off.items.every((i) => i.needsHelper)).toBe(true)
    const on = buildOptimizePlan(input({ helperConnected: true }))
    expect(on.items.some((i) => i.needsHelper)).toBe(false)
  })

  it('offers only the start-up entries the Start-up page rates high, that are on and that it can change', () => {
    const startup: StartupList = {
      entries: [
        entry({}),
        entry({ id: 'hkcu-run:Spotify', name: 'Spotify', impact: 'medium' }),
        entry({ id: 'hkcu-run:Wallpaper', name: 'Wallpaper', enabled: false }),
        entry({ id: 'hklm-run:Teams', name: 'Teams', source: 'hklm-run', canChange: false, readOnlyReason: 'admin only' }),
        entry({ id: 'hkcu-run:Vizor', name: 'Vizor', isSelf: true })
      ],
      changes: [],
      problems: [],
      safeMode: false
    }
    const p = buildOptimizePlan(input({ games: [], startup }))
    expect(p.items.map((i) => i.id)).toEqual(['startup:hkcu-run:Steam'])
    // shown but left unticked: the owner chose that start-up apps are opt-in
    expect(p.items[0]?.recommended).toBe(false)
    expect(p.items[0]?.needsHelper).toBe(false)
    expect(p.items[0]?.note).toBe('Game launcher.')
    expect(p.skipped).toEqual([{ kind: 'startup', subject: 'Teams', reason: 'admin only' }])
    expect(p.gameCount).toBe(0)
  })

  it('links Doctor findings: power plan, Game Mode and disk space', () => {
    const p = buildOptimizePlan(input({ doctor: [check('power-plan', 'warn', 'Power saver'), check('game-mode', 'warn', 'Game Mode off'), check('disk-space', 'fail', 'C: is full')] }))
    expect(p.items.find((i) => i.kind === 'powerPlan')?.doctor).toBe('Power saver')
    expect(p.items.find((i) => i.kind === 'boostPreset')?.doctor).toBe('Game Mode off')
    expect(p.diskNote).toBe('C: is full')
    const passing = buildOptimizePlan(input({ doctor: [check('power-plan', 'pass'), check('disk-space', 'pass')] }))
    expect(passing.items.every((i) => i.doctor === null)).toBe(true)
    expect(passing.diskNote).toBeNull()
  })

  it('says what else turning a game boost on would do', () => {
    const p = buildOptimizePlan(input({ games: [{ id: 'g1', name: 'Arc', boost: boost({ closeApps: ['chrome.exe'], raisePriority: true }) }] }))
    expect(p.items[0]?.note).toContain('chrome.exe')
    const on = buildOptimizePlan(input({ games: [{ id: 'g1', name: 'Arc', boost: boost({ enabled: true, closeApps: ['chrome.exe'] }) }] }))
    expect(on.items.find((i) => i.kind === 'boostPreset')?.note).toBeNull()
  })

  it('applies start-up first, then the power plan, then the preset', () => {
    const order = inApplyOrder([{ kind: 'boostPreset' }, { kind: 'powerPlan' }, { kind: 'startup' }, { kind: 'boostPreset' }] as const)
    expect(order.map((i) => i.kind)).toEqual(['startup', 'powerPlan', 'boostPreset', 'boostPreset'])
  })
})

// ---- the service, against the real journal, restore layer and start-up service ---------------------

class FakeRegistry implements StartupRegistry {
  approved: Record<string, Uint8Array> = {}
  async scan(): Promise<StartupScan> {
    return {
      run: { 'hkcu-run': [{ name: 'Steam', command: '"C:\\Steam\\steam.exe" -silent' }, { name: 'Spotify', command: '"C:\\Spotify\\Spotify.exe"' }], 'hklm-run': [], 'hklm-run32': [] },
      folders: { 'user-folder': [], 'common-folder': [] },
      approved: { 'hkcu-run': { ...this.approved }, 'hklm-run': {}, 'hklm-run32': {}, 'user-folder': {}, 'common-folder': {} },
      problems: []
    }
  }
  async publishers(): Promise<Record<string, string | null>> {
    return {}
  }
  async writeApproved(_area: string, name: string, bytes: Uint8Array): Promise<void> {
    this.approved[name] = bytes
  }
}

/** Game settings in memory that can be told to fail. */
function fakeSettings(games: GameLike[]): GameSettings & { failTweaksFor: Set<string>; tweaks: Map<string, TweakId[]> } {
  const tweaks = new Map<string, TweakId[]>()
  const failTweaksFor = new Set<string>()
  return {
    failTweaksFor,
    tweaks,
    games: () => games,
    setBasicBoost: (id, patch) => {
      const g = games.find((x) => x.id === id)
      if (!g) throw new Error('gone')
      g.boost = { ...g.boost, enabled: patch.enabled, ...(patch.powerPlan ? { powerPlan: patch.powerPlan } : {}) }
    },
    tweaksOf: (id) => tweaks.get(id) ?? [],
    setTweaks: (id, list) => {
      if (failTweaksFor.has(id)) throw new Error('boost2.json could not be written')
      tweaks.set(id, [...list])
    }
  }
}

describe('OptimizeService', () => {
  let dir: string
  let games: GameLike[]
  let settings: ReturnType<typeof fakeSettings>
  let registry: FakeRegistry
  let journal: ChangeJournal
  let restore: RestoreService
  let undone: string[]
  let seq = 0

  const make = (): OptimizeService => {
    const startup = new StartupService({
      filePath: path.join(dir, 'startup.json'),
      safeMode: false,
      registry,
      now: () => new Date(),
      newId: () => `c${seq++}`,
      self: { names: ['Vizor'], exePath: 'C:\\Vizor\\Vizor.exe' },
      log: () => undefined,
      recorder: journal
    })
    const svc = new OptimizeService({
      filePath: path.join(dir, 'optimize.json'),
      safeMode: false,
      settings,
      powerPlans: async () => SAFE_MODE_POWER_PLANS.map((p) => ({ ...p })),
      startup,
      doctorChecks: async () => [],
      helperConnected: () => false,
      recorder: journal,
      journalEntries: () => journal.entries(),
      undoEntry: async (id) => {
        undone.push(journal.find(id)?.target ?? id)
        return restore.undoOne(id)
      },
      now: () => new Date(),
      newId: () => String(seq++),
      log: () => undefined
    })
    restore.register(startupOwner(startup))
    restore.register(optimizeOwner(svc))
    return svc
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-optimize-'))
    games = [
      { id: 'g1', name: 'Arc', boost: boost() },
      { id: 'g2', name: 'Bolt', boost: boost({ enabled: true }) }
    ]
    settings = fakeSettings(games)
    registry = new FakeRegistry()
    journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => new Date(), newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
    restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
    undone = []
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('applies the ticked items in order, journals each one, and undoes them in reverse', async () => {
    const svc = make()
    const plan = await svc.makePlan()
    expect(plan.items.map((i) => i.id)).toEqual(['startup:hkcu-run:Steam', 'powerPlan:g1', 'powerPlan:g2', 'boostPreset:g1', 'boostPreset:g2'])
    const state = await svc.apply({ planId: plan.id, itemIds: plan.items.map((i) => i.id) })
    expect(state.busy).toBe(false)
    const run = state.lastRun
    expect(run?.items.map((i) => [i.itemId, i.status])).toEqual([
      ['startup:hkcu-run:Steam', 'applied'],
      ['powerPlan:g1', 'applied'],
      ['powerPlan:g2', 'applied'],
      ['boostPreset:g1', 'applied'],
      ['boostPreset:g2', 'applied']
    ])
    expect(run?.items.every((i) => i.journalId !== null)).toBe(true)
    expect(journal.entries().map((e) => e.source)).toEqual(['startup', 'optimize', 'optimize', 'optimize', 'optimize'])
    expect(games[0]?.boost).toMatchObject({ enabled: true, powerPlan: 'high' })
    expect(settings.tweaksOf('g1')).toEqual([...SAFE_TWEAKS])
    expect((await svc.makePlan()).items).toEqual([]) // nothing left to do

    const after = await svc.undoAll()
    expect(undone).toEqual(['optimize boostPreset g2', 'optimize boostPreset g1', 'optimize powerPlan g2', 'optimize powerPlan g1', 'startup hkcu-run:Steam'])
    expect(after.lastRun?.items.every((i) => i.undo?.result === 'restored')).toBe(true)
    expect(after.lastRun?.undoneAt).not.toBeNull()
    expect(after.busy).toBe(false)
    expect(games[0]?.boost).toMatchObject({ enabled: false, powerPlan: 'none' })
    expect(games[1]?.boost).toMatchObject({ enabled: true, powerPlan: 'none' })
    expect(settings.tweaksOf('g1')).toEqual([])
    expect(registry.approved['Steam']?.[0]).toBe(0x02) // enabled again
    expect(journal.entries().every((e) => e.status === 'restored')).toBe(true)
    await expect(svc.undoAll()).rejects.toThrow(/already undone/)
  })

  it('applies only what was ticked', async () => {
    const svc = make()
    const plan = await svc.makePlan()
    const state = await svc.apply({ planId: plan.id, itemIds: ['powerPlan:g1'] })
    expect(state.lastRun?.items.map((i) => i.itemId)).toEqual(['powerPlan:g1'])
    expect(registry.approved['Steam']).toBeUndefined()
  })

  it('shows a failed item, keeps going, and undo leaves the failed one alone', async () => {
    const svc = make()
    settings.failTweaksFor.add('g1')
    const plan = await svc.makePlan()
    const state = await svc.apply({ planId: plan.id, itemIds: plan.items.map((i) => i.id) })
    const run = state.lastRun
    if (!run) throw new Error('no run')
    const failed = run.items.find((i) => i.itemId === 'boostPreset:g1')
    expect(failed?.status).toBe('failed')
    expect(failed?.error).toContain('boost2.json could not be written')
    expect(run.items.filter((i) => i.status === 'applied')).toHaveLength(4)
    expect(runCounts(run)).toMatchObject({ applied: 4, failed: 1, skipped: 0 })
    // The journal line of the failed one says it failed on apply.
    expect(journal.entries().find((e) => e.target === 'optimize boostPreset g1')).toMatchObject({ status: 'failed', failedAt: 'apply' })
    expect(undoQueue(run).map((i) => i.itemId)).not.toContain('boostPreset:g1')
    const after = await svc.undoAll()
    expect(undone).not.toContain('optimize boostPreset g1')
    expect(after.lastRun?.items.find((i) => i.itemId === 'boostPreset:g1')?.undo).toBeNull()
  })

  it('reports per item when something was changed since, and still undoes the rest', async () => {
    const svc = make()
    const plan = await svc.makePlan()
    await svc.apply({ planId: plan.id, itemIds: ['powerPlan:g1', 'startup:hkcu-run:Steam'] })
    const g = games[0]
    if (g) g.boost = { ...g.boost, powerPlan: 'ultimate' } // the owner changed it by hand afterwards
    const after = await svc.undoAll()
    const power = after.lastRun?.items.find((i) => i.itemId === 'powerPlan:g1')
    expect(power?.undo?.result).toBe('refused')
    expect(power?.undo?.reason).toBeTruthy()
    expect(after.lastRun?.items.find((i) => i.itemId === 'startup:hkcu-run:Steam')?.undo?.result).toBe('restored')
    expect(games[0]?.boost.powerPlan).toBe('ultimate') // left as the owner set it
  })

  it('refuses an old plan and an empty selection', async () => {
    const svc = make()
    const first = await svc.makePlan()
    await svc.makePlan()
    await expect(svc.apply({ planId: first.id, itemIds: ['powerPlan:g1'] })).rejects.toThrow(/out of date/)
    const plan = await svc.makePlan()
    await expect(svc.apply({ planId: plan.id, itemIds: [] })).rejects.toThrow(/Nothing is ticked/)
    await expect(svc.apply({ planId: plan.id, itemIds: ['nope'] })).rejects.toThrow(/not in the plan/)
  })

  it('remembers the run across a restart so Undo everything still works', async () => {
    const svc = make()
    const plan = await svc.makePlan()
    await svc.apply({ planId: plan.id, itemIds: ['powerPlan:g1'] })
    restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
    const again = make()
    expect(again.state().lastRun?.items).toHaveLength(1)
    const after = await again.undoAll()
    expect(after.lastRun?.items[0]?.undo?.result).toBe('restored')
    expect(games[0]?.boost).toMatchObject({ enabled: false, powerPlan: 'none' })
  })

  it('a plan that could not read something says so and still offers the rest', async () => {
    const svc = new OptimizeService({
      filePath: path.join(dir, 'optimize.json'),
      safeMode: false,
      settings,
      powerPlans: async () => {
        throw new Error('powercfg failed')
      },
      startup: { list: async () => ({ entries: [], changes: [], problems: [], safeMode: false }), setEnabled: async () => undefined },
      doctorChecks: async () => [],
      helperConnected: () => true,
      recorder: journal,
      journalEntries: () => journal.entries(),
      undoEntry: (id) => restore.undoOne(id),
      now: () => new Date(),
      newId: () => String(seq++),
      log: () => undefined
    })
    const plan = await svc.makePlan()
    expect(plan.problems.join(' ')).toContain('powercfg failed')
    expect(plan.items.map((i) => i.kind)).toEqual(['boostPreset', 'boostPreset'])
  })
})

describe('memoryGameSettings (safe mode)', () => {
  it('keeps every change in memory and never calls the real setters', () => {
    const real = { games: () => [{ id: 'g1', name: 'Arc', boost: boost() }], tweaksOf: () => [] as TweakId[] }
    const mem = memoryGameSettings(real)
    mem.setBasicBoost('g1', { enabled: true, powerPlan: 'high' })
    mem.setTweaks('g1', SAFE_TWEAKS)
    expect(mem.games()[0]?.boost).toMatchObject({ enabled: true, powerPlan: 'high' })
    expect(mem.tweaksOf('g1')).toEqual([...SAFE_TWEAKS])
    expect(real.games()[0]?.boost.enabled).toBe(false)
  })
})
