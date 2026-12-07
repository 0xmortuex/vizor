/**
 * corepark: the CPU step of a game profile. Everything runs against MemoryCoreParkOps (a PC in memory);
 * nothing here runs powercfg.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  chosenWrites,
  COREPARK_FILE,
  CPU_SETTINGS,
  cpuCode,
  cpuFromPreset,
  profileCpuSchema,
  SUB_PROCESSOR_GUID,
  type ProfileCpu
} from '../src/shared/corepark'
import { buildCoreParkArgs, parseProcessorQuery, refuseValue } from '../src/main/corepark/powercfg'
import { balancedPlan, MemoryCoreParkOps, renderProcessorQuery } from '../src/main/corepark/ops'
import { CoreParkService } from '../src/main/corepark/service'
import { createCoreParkHandlers } from '../src/main/corepark/handlers'
import { ProfileEngine } from '../src/main/profiles/engine'
import { createProfileBackend, type ProfileBackendDeps } from '../src/main/profiles/backend'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'
import { emptyProfile, PROFILES_FILE, profileSettingsSchema, wantedCode, type ProfileSettings } from '../src/shared/profiles'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-corepark-test-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

/** Real `powercfg /qh SCHEME_CURRENT SUB_PROCESSOR` output (English, CRLF), cut down: hidden settings and one that Vizor does not use. */
const REAL_QH = [
  'Power Scheme GUID: 44444444-4444-4444-4444-444444444452  (Hone Ultimate Power Plan V5)',
  '  Subgroup GUID: 54533251-82be-4824-96c1-47b60b740d00  (Processor power management)',
  '    GUID Alias: SUB_PROCESSOR',
  '    Power Setting GUID: 06cadf0e-64ed-448a-8927-ce7bf90eb35d  (Processor performance increase threshold)',
  '      GUID Alias: PERFINCTHRESHOLD',
  '      Minimum Possible Setting: 0x00000000',
  '      Maximum Possible Setting: 0x00000064',
  '      Possible Settings increment: 0x00000001',
  '      Possible Settings units: %',
  '    Current AC Power Setting Index: 0x0000001e',
  '    Current DC Power Setting Index: 0x0000005a',
  '',
  '    Power Setting GUID: 0cc5b647-c1df-4637-891a-dec35c318583  (Processor performance core parking min cores)',
  '      GUID Alias: CPMINCORES',
  '      Minimum Possible Setting: 0x00000000',
  '      Maximum Possible Setting: 0x00000064',
  '      Possible Settings increment: 0x00000001',
  '      Possible Settings units: %',
  '    Current AC Power Setting Index: 0x00000064',
  '    Current DC Power Setting Index: 0x0000000a',
  '',
  '    Power Setting GUID: 36687f9e-e3a5-4dbf-b1dc-15eb381c6863  (Processor energy performance preference policy)',
  '      GUID Alias: PERFEPP',
  '      Minimum Possible Setting: 0x00000000',
  '      Maximum Possible Setting: 0x00000064',
  '      Possible Settings increment: 0x00000001',
  '      Possible Settings units: %',
  '    Current AC Power Setting Index: 0x00000005',
  '    Current DC Power Setting Index: 0x00000032',
  '',
  '    Power Setting GUID: be337238-0d82-4146-a960-4f3749d470c7  (Processor performance boost mode)',
  '      GUID Alias: PERFBOOSTMODE',
  '      Possible Setting Index: 000',
  '      Possible Setting Friendly Name: Disabled',
  '      Possible Setting Index: 001',
  '      Possible Setting Friendly Name: Enabled',
  '      Possible Setting Index: 002',
  '      Possible Setting Friendly Name: Aggressive',
  '    Current AC Power Setting Index: 0x00000000',
  '    Current DC Power Setting Index: 0x00000001',
  ''
].join('\r\n')

/** The same in Turkish words: only GUIDs, 0x numbers and option indexes are relied on. */
const TURKISH_QH = REAL_QH.replace(/Power Scheme GUID/g, 'Güç Düzeni GUID')
  .replace(/Subgroup GUID/g, 'Alt Grup GUID')
  .replace(/Power Setting GUID/g, 'Güç Ayarı GUID')
  .replace(/Current AC Power Setting Index/g, 'Geçerli AC Güç Ayarı Dizini')
  .replace(/Current DC Power Setting Index/g, 'Geçerli DC Güç Ayarı Dizini')
  .replace(/Possible Setting Index/g, 'Olası Ayar Dizini')
  .replace(/(Minimum|Maximum) Possible Setting/g, 'Olası $1 Ayar')
  .replace(/Hone Ultimate Power Plan V5/, 'Dengeli')

describe('corepark: parsing powercfg /qh', () => {
  it('reads the plan, the AC and DC values, the range and the options', () => {
    const q = parseProcessorQuery(REAL_QH)
    expect(q.scheme).toEqual({ guid: '44444444-4444-4444-4444-444444444452', name: 'Hone Ultimate Power Plan V5' })
    expect(q.settings.get(CPU_SETTINGS.minCores.guid)).toMatchObject({ ac: 100, dc: 10, min: 0, max: 100, options: [] })
    expect(q.settings.get(CPU_SETTINGS.epp.guid)).toMatchObject({ ac: 5, dc: 50 })
    expect(q.settings.get(CPU_SETTINGS.boostMode.guid)).toMatchObject({ ac: 0, dc: 1, min: null, max: null, options: [0, 1, 2] })
    // a setting Vizor does not use is read too, and one that is not listed is absent
    expect(q.settings.get('06cadf0e-64ed-448a-8927-ce7bf90eb35d')).toMatchObject({ ac: 30, dc: 90 })
    expect(q.settings.has(CPU_SETTINGS.minState.guid)).toBe(false)
    expect(q.settings.has(SUB_PROCESSOR_GUID)).toBe(false)
  })

  it('does not depend on the language of Windows', () => {
    const en = parseProcessorQuery(REAL_QH)
    const tr = parseProcessorQuery(TURKISH_QH)
    expect([...tr.settings.values()]).toEqual([...en.settings.values()])
    expect(tr.scheme).toEqual({ guid: en.scheme.guid, name: 'Dengeli' })
  })

  it('raises on output without a plan or without values', () => {
    expect(() => parseProcessorQuery('Invalid Parameters -- try "/?" for help')).toThrow(/power plan/)
    expect(() => parseProcessorQuery(REAL_QH.replace(/Current (AC|DC) Power Setting Index: 0x0000000a/, ''))).toThrow(/values of setting/)
  })

  it('the memory PC prints what the parser reads back', () => {
    const p = balancedPlan()
    const q = parseProcessorQuery(renderProcessorQuery(p))
    expect(q.scheme.guid).toBe(p.guid)
    expect(q.settings.get(CPU_SETTINGS.epp.guid)).toMatchObject({ ac: 33, dc: 50 })
    expect(q.settings.get(CPU_SETTINGS.boostMode.guid)?.options).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('refuses a value the PC does not have or does not accept', () => {
    const q = parseProcessorQuery(REAL_QH)
    expect(refuseValue(q, { key: 'minState', side: 'ac', value: 100 })).toBe('missing')
    expect(refuseValue(q, { key: 'boostMode', side: 'ac', value: 3 })).toBe('range') // this plan lists 0..2 only
    expect(refuseValue(q, { key: 'boostMode', side: 'ac', value: 2 })).toBeNull()
    expect(refuseValue(q, { key: 'epp', side: 'dc', value: 0 })).toBeNull()
  })
})

describe('corepark: the shared module', () => {
  it('a choice needs at least one value, and min state cannot be above max state', () => {
    const none = { preset: 'custom', ac: { minCores: null, boostMode: null, epp: null, minState: null, maxState: null }, dc: { minCores: null, boostMode: null, epp: null, minState: null, maxState: null } }
    expect(profileCpuSchema.safeParse(none).success).toBe(false)
    const bad = cpuFromPreset('max')
    bad.ac.minState = 100
    bad.ac.maxState = 50
    expect(profileCpuSchema.safeParse(bad).success).toBe(false)
    expect(profileCpuSchema.safeParse(cpuFromPreset('cool')).success).toBe(true)
  })

  it('a profile file from before has no cpu key and stays valid; the step is chosen only when set', () => {
    const old = { ...emptyProfile() }
    expect(profileSettingsSchema.parse(old).cpu).toBeUndefined()
    expect(wantedCode('cpu', { ...emptyProfile(), cpu: cpuFromPreset('max') })).toBe('AC parking 100, boost 2, epp 0, min 100, max 100; DC parking 100, boost 2, epp 0, max 100')
  })

  it('keeps AC and DC apart: DC is skipped without a battery', () => {
    const c = cpuFromPreset('cool')
    expect(chosenWrites(c, false).every((w) => w.side === 'ac')).toBe(true)
    expect(chosenWrites(c, true).filter((w) => w.side === 'dc').map((w) => [w.key, w.value])).toEqual([
      ['boostMode', 3],
      ['epp', 70],
      ['minState', 5]
    ])
    expect(cpuCode([])).toBe('cpu unchanged')
  })

  it('builds only powercfg value writes and the re-activation of the plan in use', () => {
    const args = buildCoreParkArgs('381B4222-F694-41F0-9685-FF5BB260DF2E', [
      { key: 'minCores', side: 'ac', value: 100 },
      { key: 'epp', side: 'dc', value: 70 }
    ])
    expect(args).toEqual([
      ['/setacvalueindex', '381b4222-f694-41f0-9685-ff5bb260df2e', SUB_PROCESSOR_GUID, CPU_SETTINGS.minCores.guid, '100'],
      ['/setdcvalueindex', '381b4222-f694-41f0-9685-ff5bb260df2e', SUB_PROCESSOR_GUID, CPU_SETTINGS.epp.guid, '70'],
      ['/setactive', 'SCHEME_CURRENT']
    ])
    expect(() => buildCoreParkArgs('SCHEME_CURRENT', [{ key: 'epp', side: 'ac', value: 1 }])).toThrow(/GUID/)
    expect(() => buildCoreParkArgs('381b4222-f694-41f0-9685-ff5bb260df2e', [])).toThrow(/nothing/)
  })

  it('the helper command accepts only table settings and allowed values', () => {
    const ok = (c: unknown): boolean => helperCommandSchema.safeParse(c).success
    const scheme = '381b4222-f694-41f0-9685-ff5bb260df2e'
    expect(ok({ type: 'corepark.set', scheme, values: [{ key: 'epp', side: 'ac', value: 0 }] })).toBe(true)
    expect(ok({ type: 'corepark.set', scheme, values: [{ key: 'boostMode', side: 'dc', value: 7 }] })).toBe(false)
    expect(ok({ type: 'corepark.set', scheme, values: [{ key: 'epp', side: 'ac', value: 101 }] })).toBe(false)
    expect(ok({ type: 'corepark.set', scheme, values: [{ key: 'PERFINCTHRESHOLD', side: 'ac', value: 1 }] })).toBe(false)
    expect(ok({ type: 'corepark.set', scheme: 'SCHEME_CURRENT', values: [{ key: 'epp', side: 'ac', value: 0 }] })).toBe(false)
    expect(ok({ type: 'corepark.set', scheme, values: [] })).toBe(false)
  })

  it('the helper runs exactly the built powercfg argument lists', async () => {
    const ran: string[][] = []
    const h = new HelperHandlers({ zapretDir: null, winwsSha256: null, elevated: true, emit: () => undefined, powercfgRun: async (a) => void ran.push([...a]) })
    await h.handle({ type: 'corepark.set', scheme: '381b4222-f694-41f0-9685-ff5bb260df2e', values: [{ key: 'maxState', side: 'ac', value: 99 }] })
    expect(ran).toEqual([
      ['/setacvalueindex', '381b4222-f694-41f0-9685-ff5bb260df2e', SUB_PROCESSOR_GUID, CPU_SETTINGS.maxState.guid, '99'],
      ['/setactive', 'SCHEME_CURRENT']
    ])
  })
})

function service(ops: MemoryCoreParkOps, stepListed = (): boolean => false): CoreParkService {
  return new CoreParkService({ filePath: path.join(dir, COREPARK_FILE), ops, safeMode: true, now: () => new Date('2026-12-07T10:00:00Z'), log: () => undefined, stepListed })
}

const valuesOf = (ops: MemoryCoreParkOps): unknown => JSON.parse(JSON.stringify((ops.plans[0] as { values: unknown }).values))

describe('corepark: apply and put back', () => {
  it('applies to the active plan and puts back the exact values before', async () => {
    const ops = new MemoryCoreParkOps(true)
    const before = valuesOf(ops)
    const svc = service(ops)
    const plan = await svc.plan(cpuFromPreset('max'))
    expect(plan.already).toBe(false)
    expect(plan.before).toBe('AC parking 10, boost 2, epp 33, min 5, max 100; DC parking 10, boost 2, epp 50, max 100')
    const token = await svc.apply(cpuFromPreset('max'), 'Arc Raiders')
    expect(ops.plans[0]?.values.minCores).toEqual({ ac: 100, dc: 100 })
    expect(ops.plans[0]?.values.minState).toEqual({ ac: 100, dc: 5 }) // DC min state: "leave"
    // values already as wanted (boost 2, max 100) are not written
    expect(ops.writes[0]?.values.map((w) => `${w.side}:${w.key}`)).toEqual(['ac:minCores', 'ac:epp', 'ac:minState', 'dc:minCores', 'dc:epp'])
    expect(await svc.current(token)).toBe(plan.after)
    expect((await svc.plan(cpuFromPreset('max'))).already).toBe(true)
    await svc.undo(token)
    expect(valuesOf(ops)).toEqual(before)
    expect(await svc.current(token)).toBe(plan.before)
  })

  it('keeps AC and DC apart: without a battery the DC values are not touched', async () => {
    const ops = new MemoryCoreParkOps(false)
    const svc = service(ops)
    const token = await svc.apply(cpuFromPreset('cool'), 'Game')
    expect(token.changes.every((c) => c.side === 'ac')).toBe(true)
    expect(ops.plans[0]?.values.epp).toEqual({ ac: 50, dc: 50 })
    expect(ops.plans[0]?.values.boostMode).toEqual({ ac: 3, dc: 2 })
    // a DC-only choice on a PC without a battery is "already" (nothing to do)
    const dcOnly: ProfileCpu = { preset: 'custom', ac: { minCores: null, boostMode: null, epp: null, minState: null, maxState: null }, dc: { minCores: null, boostMode: null, epp: 90, minState: null, maxState: null } }
    await svc.undo(token)
    expect(await svc.plan(dcOnly)).toEqual({ already: true, before: 'cpu unchanged', after: 'cpu unchanged' })
  })

  it('puts back on the plan it wrote to, even when another plan is active by then', async () => {
    const other = { ...balancedPlan(), guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance' }
    const ops = new MemoryCoreParkOps(true, [balancedPlan(), other])
    const svc = service(ops)
    const token = await svc.apply(cpuFromPreset('max'), 'Game')
    ops.active = other.guid
    await svc.undo(token)
    expect(ops.plans[0]?.values.minCores).toEqual({ ac: 10, dc: 10 })
    expect(ops.writes.at(-1)?.scheme).toBe('381b4222-f694-41f0-9685-ff5bb260df2e')
  })

  it('a failed write is undone, the record goes and the error is raised', async () => {
    const ops = new MemoryCoreParkOps(true)
    const svc = service(ops)
    ops.failNextWrite = new Error('The admin helper is not running.')
    await expect(svc.apply(cpuFromPreset('max'), 'Game')).rejects.toThrow(/admin helper/)
    expect(ops.plans[0]?.values.minCores).toEqual({ ac: 10, dc: 10 })
    expect((await svc.state()).leftover).toBeNull()
  })

  it('refuses a setting the plan does not have, with its name', async () => {
    const ops = new MemoryCoreParkOps(true)
    ops.missing = ['epp']
    await expect(service(ops).plan(cpuFromPreset('max'))).rejects.toThrow(/PERFEPP/)
    expect(ops.writes).toEqual([])
  })

  it('crash: the record written before the change puts the values back at the next start', async () => {
    const ops = new MemoryCoreParkOps(true)
    const before = valuesOf(ops)
    await service(ops).apply(cpuFromPreset('max'), 'Arc Raiders')
    // The app stops here: the profile engine never saved its step. A new run starts:
    const next = service(ops)
    expect((await next.state()).leftover?.gameName).toBe('Arc Raiders')
    await expect(next.apply(cpuFromPreset('cool'), 'Other')).rejects.toThrow(/not been put back/)
    expect(await next.recoverLeftover()).toMatch(/Arc Raiders/)
    expect(valuesOf(ops)).toEqual(before)
    expect(await next.recoverLeftover()).toBeNull()
  })

  it('crash: a record that a profile step still lists is left to the profile', async () => {
    const ops = new MemoryCoreParkOps(true)
    await service(ops).apply(cpuFromPreset('max'), 'Game')
    const next = service(ops, () => true)
    expect(await next.recoverLeftover()).toBeNull()
    expect(ops.plans[0]?.values.minCores).toEqual({ ac: 100, dc: 100 })
    await expect(createCoreParkHandlers(next, () => true)['corepark:putBack']()).rejects.toThrow(/Try again/)
  })

  it('state lists the raw values, the GUIDs and the battery', async () => {
    const s = await service(new MemoryCoreParkOps(false)).state()
    expect(s.battery).toBe(false)
    expect(s.scheme?.name).toBe('Balanced')
    expect(s.rows.find((r) => r.key === 'minCores')).toMatchObject({ alias: 'CPMINCORES', guid: CPU_SETTINGS.minCores.guid, ac: 10, dc: 10, min: 0, max: 100 })
    expect(s.problem).toBeNull()
  })
})

// ---- through the game profile engine --------------------------------------------------------------------

function recorder(): ChangeRecorder & { entries: (ChangeInput & { status: string })[] } {
  const entries: (ChangeInput & { status: string })[] = []
  return {
    entries,
    begin: (c) => {
      entries.push({ ...c, status: 'pending' })
      return `j${entries.length}`
    },
    applied: (id) => {
      const e = entries[Number(id.slice(1)) - 1]
      if (e) e.status = 'applied'
    },
    failed: () => undefined,
    discard: () => undefined,
    reverted: () => undefined,
    amended: () => undefined
  }
}

function profileEngine(ops: MemoryCoreParkOps, journal = recorder()): { engine: ProfileEngine; cpu: CoreParkService } {
  let engine: ProfileEngine | null = null
  const cpu = service(ops, () => engine?.state().active?.steps.some((s) => s.kind === 'cpu') ?? false)
  // Only the CPU step is used here; the other services are never reached.
  const deps = { cpu } as unknown as ProfileBackendDeps
  engine = new ProfileEngine({
    filePath: path.join(dir, PROFILES_FILE),
    backend: createProfileBackend(deps),
    recorder: journal,
    now: () => new Date('2026-12-07T10:00:00Z'),
    safeMode: true,
    log: () => undefined,
    gateSkipped: () => new Set()
  })
  return { engine, cpu }
}

const GAME = { id: 'g1', name: 'Arc Raiders' }
const withCpu = (c: ProfileCpu): ProfileSettings => ({ ...emptyProfile(), cpu: c })

describe('corepark: as a game profile step', () => {
  it('journals first, applies on start and puts back on exit', async () => {
    const ops = new MemoryCoreParkOps(true)
    const before = valuesOf(ops)
    const journal = recorder()
    const { engine } = profileEngine(ops, journal)
    engine.set(GAME.id, withCpu(cpuFromPreset('max')))
    expect(await engine.gameStarted(GAME)).toMatchObject({ applied: 1, failed: [] })
    expect(journal.entries[0]).toMatchObject({ source: 'profile', target: 'game profile cpu', status: 'applied', before: 'AC parking 10, boost 2, epp 33, min 5, max 100; DC parking 10, boost 2, epp 50, max 100' })
    expect(engine.state().active?.steps.map((s) => s.kind)).toEqual(['cpu'])
    expect(ops.plans[0]?.values.epp).toEqual({ ac: 0, dc: 0 })
    expect(await engine.gameExited(GAME)).toEqual([])
    expect(valuesOf(ops)).toEqual(before)
  })

  it('waits for the game like the boost (it may switch the power plan first)', async () => {
    const ops = new MemoryCoreParkOps(true)
    const { engine } = profileEngine(ops)
    engine.set(GAME.id, withCpu(cpuFromPreset('cool')))
    const { PROCESS_BOUND_KINDS } = await import('../src/main/profiles/engine')
    expect(PROCESS_BOUND_KINDS).toContain('cpu')
    expect(await engine.gameStarted(GAME, PROCESS_BOUND_KINDS)).toBeNull()
    expect(ops.writes).toEqual([])
    expect(await engine.gameAppeared(GAME, PROCESS_BOUND_KINDS)).toMatchObject({ applied: 1 })
  })

  it('crash: the profile puts the values back at the next start, and the record is gone', async () => {
    const ops = new MemoryCoreParkOps(true)
    const before = valuesOf(ops)
    const first = profileEngine(ops)
    first.engine.set(GAME.id, withCpu(cpuFromPreset('max')))
    await first.engine.gameStarted(GAME)
    // the app stops without gameExited; the next run:
    const next = profileEngine(ops)
    const r = await next.engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(valuesOf(ops)).toEqual(before)
    expect(await next.cpu.recoverLeftover()).toBeNull()
  })

  it('a failed put back keeps the step on for "Try again"; the record waits for it', async () => {
    const ops = new MemoryCoreParkOps(true)
    const { engine, cpu } = profileEngine(ops)
    engine.set(GAME.id, withCpu(cpuFromPreset('max')))
    await engine.gameStarted(GAME)
    ops.failNextWrite = new Error('The admin helper is not running.')
    const problems = await engine.gameExited(GAME)
    expect(problems[0]).toMatch(/admin helper/)
    expect(await cpu.recoverLeftover()).toBeNull() // the profile owns it
    await engine.retry()
    expect(ops.plans[0]?.values.minCores).toEqual({ ac: 10, dc: 10 })
    expect(engine.state().active).toBeNull()
  })
})
