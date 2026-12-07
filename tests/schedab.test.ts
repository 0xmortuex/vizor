/**
 * schedab: Windows foreground scheduling presets (Win32PrioritySeparation) and their A/B test. Everything runs
 * against an in-memory registry value and a real change journal in a temporary folder: the real registry of
 * this PC is never read or changed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  SCHED_PRESETS,
  SCHED_TARGET,
  decodeBits,
  presetOf,
  presetState,
  sameBehaviour,
  type SchedState
} from '../src/shared/schedab'
import { MemorySchedBackend, buildSchedReadScript, buildSchedSetScript, parseSchedSetOutput } from '../src/main/schedab/registry'
import { SchedService } from '../src/main/schedab/service'
import { SchedAbService } from '../src/main/schedab/ab-service'
import { AB_PLAN, abSentence, abVerdict } from '../src/main/schedab/ab-logic'
import { PART_SECONDS, QUICK_PLAN, TOTAL_SECONDS, type PartResult } from '../src/main/boost2/quick-logic'
import type { MetricsLike } from '../src/main/boost2/service'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'
import { normal, rng } from './tune-sim'

const dw = (value: number): SchedState => ({ kind: 'dword', value })
const ABSENT: SchedState = { kind: 'absent', value: null }

let dir: string
let journal: ChangeJournal
let seq = 0

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-schedab-'))
  seq = 0
  journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => new Date(), newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

function service(backend: MemorySchedBackend): SchedService {
  return new SchedService({ backend, recorder: journal, journalEntries: () => journal.entries(), safeMode: false, log: () => undefined })
}

const lines = (): ReturnType<ChangeJournal['entries']> => journal.entries().filter((e) => e.source === 'schedab')

// ---- presets and bits ---------------------------------------------------------------------------------

describe('presets', () => {
  it('has the six presets with the documented values', () => {
    expect(SCHED_PRESETS.map((p) => [p.id, p.value, p.extra])).toEqual([
      ['original', null, false],
      ['responsive', 0x26, false],
      ['steady', 0x28, false],
      ['steadyBoost', 0x2a, false],
      ['longVariable', 0x16, true],
      ['longFixed', 0x18, true]
    ])
  })

  it('decodes the three bit fields', () => {
    expect(decodeBits(0x26)).toMatchObject({ length: 'short', kind: 'variable', boost: 'triple', boostActs: true })
    expect(decodeBits(0x28)).toMatchObject({ length: 'short', kind: 'fixed', boost: 'none', boostActs: false })
    expect(decodeBits(0x2a)).toMatchObject({ length: 'short', kind: 'fixed', boost: 'triple', boostActs: false })
    expect(decodeBits(0x16)).toMatchObject({ length: 'long', kind: 'variable', boost: 'triple' })
    expect(decodeBits(0x18)).toMatchObject({ length: 'long', kind: 'fixed', boost: 'none' })
    expect(decodeBits(0x02)).toMatchObject({ length: 'default', kind: 'default', boost: 'triple', effectiveLength: 'short', effectiveKind: 'variable', extraBits: false })
    expect(decodeBits(0x126).extraBits).toBe(true)
  })

  it('knows which values schedule the same on desktop Windows', () => {
    expect(sameBehaviour(0x02, 0x26)).toBe(true)
    expect(sameBehaviour(0x28, 0x2a)).toBe(true)
    expect(sameBehaviour(0x26, 0x28)).toBe(false)
    expect(sameBehaviour(0x16, 0x26)).toBe(false)
  })

  it('"original" is whatever this PC had, and the value now maps back to its preset', () => {
    expect(presetState('original', dw(0x18))).toEqual(dw(0x18))
    expect(presetState('original', ABSENT)).toEqual(ABSENT)
    expect(presetState('steady', ABSENT)).toEqual(dw(0x28))
    expect(presetOf(dw(0x28), dw(2))).toBe('steady')
    expect(presetOf(dw(2), dw(2))).toBe('original')
    expect(presetOf(dw(0x26), dw(0x26))).toBe('original')
    expect(presetOf(dw(0x3f), dw(2))).toBeNull()
  })
})

// ---- the script and the helper command ----------------------------------------------------------------

describe('registry script and helper command', () => {
  it('writes only the one constant value, a checked DWORD', () => {
    const s = buildSchedSetScript(0x26)
    expect(s).toContain("$sub = 'SYSTEM\\CurrentControlSet\\Control\\PriorityControl'")
    expect(s).toContain("$name = 'Win32PrioritySeparation'")
    expect(s).toContain('[uint32]38')
    expect(s).not.toContain('CreateSubKey')
    expect(buildSchedSetScript(null)).toContain('DeleteValue($name)')
    expect(buildSchedReadScript()).not.toContain('SetValue')
    expect(() => buildSchedSetScript(-1)).toThrow(/not a DWORD/)
    expect(() => buildSchedSetScript(4294967296)).toThrow(/not a DWORD/)
    expect(() => buildSchedSetScript(1.5)).toThrow(/not a DWORD/)
  })

  it('the helper accepts sched.set with a DWORD or null and nothing else', () => {
    expect(helperCommandSchema.safeParse({ type: 'sched.set', value: 0x28 }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'sched.set', value: null }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'sched.set', value: -1 }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'sched.set', value: 2, key: 'HKLM\\x' }).success).toBe(false)
  })

  it('the helper runs exactly the built script and returns what it read back', async () => {
    const scripts: string[] = []
    const h = new HelperHandlers({
      schedSetRun: async (script) => {
        scripts.push(script)
        return JSON.stringify({ before: { kind: 'dword', value: 2 }, after: { kind: 'dword', value: 40 } })
      }
    } as ConstructorParameters<typeof HelperHandlers>[0])
    await expect(h.handle({ type: 'sched.set', value: 40 })).resolves.toEqual({ before: dw(2), after: dw(40) })
    expect(scripts).toEqual([buildSchedSetScript(40)])
    expect(parseSchedSetOutput('{"before":{"kind":"absent","value":null},"after":{"kind":"dword","value":38}}')).toEqual({ before: ABSENT, after: dw(38) })
  })
})

// ---- applying and undoing -----------------------------------------------------------------------------

describe('presets: apply and the exact original', () => {
  it('keeps the original across several presets in ONE journal line, and Undo writes it back', async () => {
    const reg = new MemorySchedBackend(dw(2))
    const svc = service(reg)
    await svc.applyPreset('responsive')
    expect(reg.state).toEqual(dw(0x26))
    await svc.applyPreset('steady')
    await svc.applyPreset('longFixed')
    expect(reg.state).toEqual(dw(0x18))
    expect(lines()).toHaveLength(1)
    const line = lines()[0]
    expect(line).toMatchObject({ target: SCHED_TARGET, status: 'persistent', persistent: true, before: '0x02 (2)', after: '0x18 (24)', ref: { before: dw(2) } })
    const snap = await svc.snapshot()
    expect(snap).toMatchObject({ changed: true, original: dw(2), state: dw(0x18), preset: 'longFixed' })
    await svc.undo()
    expect(reg.state).toEqual(dw(2))
    expect(lines()[0]?.status).toBe('restored')
    expect((await svc.snapshot()).changed).toBe(false)
    await expect(svc.undo()).rejects.toThrow(/nothing to put back/)
  })

  it('puts back an unusual original exactly, also "no value at all"', async () => {
    const reg = new MemorySchedBackend(dw(0x3f))
    const svc = service(reg)
    await svc.applyPreset('steady')
    await svc.undo()
    expect(reg.state).toEqual(dw(0x3f))

    const absent = new MemorySchedBackend(ABSENT)
    const svc2 = service(absent)
    await svc2.applyPreset('responsive')
    expect(absent.state).toEqual(dw(0x26))
    await svc2.undo()
    expect(absent.state).toEqual(ABSENT)
    expect(absent.sets).toEqual([0x26, null])
  })

  it('choosing "Default" is the same as Undo; choosing the value it already has changes nothing', async () => {
    const reg = new MemorySchedBackend(dw(2))
    const svc = service(reg)
    await svc.applyPreset('original')
    expect(reg.sets).toEqual([])
    expect(lines()).toHaveLength(0)
    await svc.applyPreset('steady')
    await svc.applyPreset('original')
    expect(reg.state).toEqual(dw(2))
    expect(lines().map((e) => e.status)).toEqual(['restored'])
  })

  it('a failed write is recorded as failed, leaves nothing on, and says why', async () => {
    const reg = new MemorySchedBackend(dw(2))
    reg.failSet = 'Access is denied.'
    const svc = service(reg)
    await expect(svc.applyPreset('steady')).rejects.toThrow('Access is denied.')
    expect(reg.state).toEqual(dw(2))
    expect(lines()[0]).toMatchObject({ status: 'failed', failedAt: 'apply' })
    expect((await svc.snapshot()).changed).toBe(false)
  })

  it('never changes a value of another type', async () => {
    const reg = new MemorySchedBackend({ kind: 'other', value: null })
    const svc = service(reg)
    await expect(svc.applyPreset('steady')).rejects.toThrow(/not a number/)
    expect(lines()).toHaveLength(0)
  })

  it('Doctor › History undoes it through the owner, back to the original', async () => {
    const reg = new MemorySchedBackend(dw(2))
    const svc = service(reg)
    const restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
    restore.register(svc.owner())
    await svc.applyPreset('responsive')
    await svc.applyPreset('steady')
    const id = lines()[0]?.id as string
    expect(await restore.inspect(id)).toMatchObject({ before: '0x02 (2)', now: '0x28 (40)', after: '0x28 (40)', stillApplied: true })
    const out = await restore.undoOne(id)
    expect(out.result).toBe('restored')
    expect(reg.state).toEqual(dw(2))
    expect((await svc.snapshot()).changed).toBe(false)
  })
})

// ---- the verdict ----------------------------------------------------------------------------------------

function part(arm: 'off' | 'on', avg: number, low: number | null, blocks = 4): PartResult {
  return { arm, blocks, avgFps: avg, low1: low, rejected: { warmup: 0, idle: 0, stall: 0, capped: 0, gap: 0 } }
}

describe('verdict', () => {
  it('uses the Quick test plan: A B B A  B A A B', () => {
    expect(AB_PLAN).toEqual(['a', 'b', 'b', 'a', 'b', 'a', 'a', 'b'])
    expect(QUICK_PLAN).toHaveLength(AB_PLAN.length)
  })

  it('B smoother: says by how much in 1% lows', () => {
    const lowsA = [60, 61, 59, 60]
    const lowsB = [66, 67, 66, 65]
    const parts = AB_PLAN.map((arm, i) => (arm === 'a' ? part('off', 100 + (i % 2), lowsA[Math.floor(i / 2)] as number) : part('on', 100 + ((i + 1) % 2), lowsB[Math.floor(i / 2)] as number)))
    const v = abVerdict(parts)
    expect(v.outcome).toBe('b-smoother')
    expect(v.lowDiffPct).toBeCloseTo(((66 - 60) / 60) * 100, 0)
    expect(abSentence(v, 'Default', 'Steady')).toMatch(/^Steady is smoother than Default by 10% in 1% lows/)
  })

  it('A smoother the other way round', () => {
    const parts = AB_PLAN.map((arm, i) => part(arm === 'a' ? 'off' : 'on', 100, arm === 'a' ? 70 + (i % 3) : 60 + (i % 2)))
    const v = abVerdict(parts)
    expect(v.outcome).toBe('a-smoother')
    expect(abSentence(v, 'Default', 'Steady')).toMatch(/^Default is smoother than Steady by \d+(\.\d)?% in 1% lows/)
  })

  it('a difference inside the noise (or under the 2% floor) is "no real difference"', () => {
    const noisy = AB_PLAN.map((arm, i) => part(arm === 'a' ? 'off' : 'on', 100, [60, 66, 58, 64, 61, 59, 65, 60][i] as number))
    expect(abVerdict(noisy).outcome).toBe('same')
    const tiny = AB_PLAN.map((arm) => part(arm === 'a' ? 'off' : 'on', 100, arm === 'a' ? 60 : 60.5))
    const v = abVerdict(tiny)
    expect(v.outcome).toBe('same')
    expect(abSentence(v, 'Default', 'Responsive')).toMatch(/^No real difference between Default and Responsive \(within noise\)/)
  })

  it('too few usable parts, or no frame times, gives no verdict', () => {
    const few = AB_PLAN.map((arm, i) => part(arm === 'a' ? 'off' : 'on', 100, 60, i < 4 ? 4 : 1))
    expect(abVerdict(few).outcome).toBe('not-enough')
    const noFrames = AB_PLAN.map((arm) => part(arm === 'a' ? 'off' : 'on', 100, null))
    const v = abVerdict(noFrames)
    expect(v.outcome).toBe('not-enough')
    expect(abSentence(v, 'A', 'B')).toMatch(/frame times/)
  })
})

// ---- the A/B test end to end ---------------------------------------------------------------------------

interface Rig {
  reg: MemorySchedBackend
  sched: SchedService
  ab: SchedAbService
  clock: { ms: number }
  running: { on: boolean }
  other: { why: string | null }
  errors: string[]
  /** The value at the start of every measured second (to check the sequencing). */
  seen: number[]
}

const GAME = { id: 'shooter', name: 'Shooter' }

function rig(start: SchedState = dw(2)): Rig {
  const reg = new MemorySchedBackend(start)
  const sched = service(reg)
  const clock = { ms: Date.parse('2026-12-07T10:00:00Z') }
  const running = { on: true }
  const other = { why: null as string | null }
  const errors: string[] = []
  const ab = new SchedAbService({
    sched,
    games: () => [GAME],
    runningPids: () => (running.on ? [200] : []),
    otherTest: () => other.why,
    changed: () => undefined,
    reportError: (m) => errors.push(m),
    now: () => new Date(clock.ms)
  })
  sched.setGuard(() => ab.guardReason())
  return { reg, sched, ab, clock, running, other, errors, seen: [] }
}

function metrics(fps: number, frames: number[]): MetricsLike {
  return { fps: { value: fps }, fpsLow1: { value: fps * 0.7 }, fpsLow01: { value: null }, sensors: { cpuLoad: { value: 40 }, gpuLoad: { value: 85 } }, frametimesMs: frames }
}

/** One second of play. `spikeMs(value)`: how long the 3% slow frames take under the scheduling value now. */
async function second(g: Rig, r: () => number, spikeMs: (value: number) => number): Promise<void> {
  g.clock.ms += 1000
  const value = g.reg.state.value ?? -1
  g.seen.push(value)
  const fps = 100 * (1 + normal(r) * 0.02)
  const n = Math.round(fps)
  const spike = spikeMs(value) * (1 + normal(r) * 0.03)
  const frames = Array.from({ length: n }, (_, i) => (i % 33 === 0 ? spike : 1000 / fps))
  const m = metrics(fps, frames)
  g.ab.onMetrics(m)
  await g.ab.tick()
}

async function play(g: Rig, spikeMs: (value: number) => number, opts: { maxSeconds?: number; each?: (s: number) => void | Promise<void> } = {}): Promise<void> {
  const r = rng(11)
  for (let s = 0; s < (opts.maxSeconds ?? TOTAL_SECONDS + 60); s++) {
    await opts.each?.(s)
    await second(g, r, spikeMs)
    if (!g.ab.snapshot(GAME.id).progress) return
  }
}

describe('A/B test', () => {
  it('is blocked until the game runs, FPS readings arrive and no other test runs', async () => {
    const g = rig()
    g.running.on = false
    expect(g.ab.snapshot(GAME.id).blocked).toMatch(/Start Shooter first/)
    g.running.on = true
    expect(g.ab.snapshot(GAME.id).blocked).toMatch(/Needs FPS readings/)
    await second(g, rng(1), () => 12)
    g.other.why = 'The Boost Quick test is running for this game.'
    expect(g.ab.snapshot(GAME.id).blocked).toBe(g.other.why)
    g.other.why = null
    expect(g.ab.snapshot(GAME.id).canStart).toBe(true)
    await expect(g.ab.start(GAME.id, 'steady', 'steady')).rejects.toThrow(/two different presets/)
    await expect(g.ab.start(GAME.id, 'original', 'responsive')).resolves.toBeUndefined()
    await g.ab.stop(GAME.id)
    // 0x2 and 0x26 differ as numbers, so they can be compared; the verdict adds that they behave alike.
    const same = rig(dw(0x26))
    await second(same, rng(1), () => 12)
    await expect(same.ab.start(GAME.id, 'original', 'responsive')).rejects.toThrow(/same value on this PC/)
  })

  it('switches A and B in the plan order, puts the value back, says which was smoother, then keeps the choice', async () => {
    const g = rig(dw(2))
    await second(g, rng(1), () => 20)
    g.seen.length = 0
    await g.ab.start(GAME.id, 'original', 'steady')
    await expect(g.sched.applyPreset('responsive')).rejects.toThrow(/A\/B test of Shooter/)
    // Steady (0x28) has shorter slow frames on this fake PC: B is smoother.
    await play(g, (v) => (v === 0x28 ? 14 : 20))
    // The value of each part follows A B B A  B A A B.
    const perPart = AB_PLAN.map((_, i) => g.seen[i * PART_SECONDS + 5])
    expect(perPart).toEqual(AB_PLAN.map((arm) => (arm === 'a' ? 2 : 0x28)))
    // Back as it was before the test, and the journal line is settled.
    expect(g.reg.state).toEqual(dw(2))
    expect((await g.sched.snapshot()).changed).toBe(false)
    const res = g.ab.snapshot(GAME.id).result
    expect(res?.outcome).toBe('b-smoother')
    expect(res?.sentence).toMatch(/^Steady is smoother than Default by \d+(\.\d)?% in 1% lows/)
    expect(res?.lowB ?? 0).toBeGreaterThan(res?.lowA ?? 0)
    expect(res?.kept).toBeNull()

    await g.ab.keep(GAME.id, 'b')
    expect(g.reg.state).toEqual(dw(0x28))
    expect(g.ab.snapshot(GAME.id).result?.kept).toBe('b')
    const line = lines().filter((e) => e.status === 'persistent')
    expect(line).toHaveLength(1)
    expect(line[0]?.ref).toEqual({ before: dw(2) })
    // Changing one's mind: keep A, the original. B is undone and the line settles.
    await g.ab.keep(GAME.id, 'a')
    expect(g.reg.state).toEqual(dw(2))
    expect((await g.sched.snapshot()).changed).toBe(false)
    expect(g.errors).toEqual([])
  })

  it('no difference in the game: "no real difference (within noise)", with the same-behaviour note', async () => {
    const g = rig(dw(2))
    await second(g, rng(1), () => 20)
    await g.ab.start(GAME.id, 'steady', 'steadyBoost')
    await play(g, () => 20)
    const res = g.ab.snapshot(GAME.id).result
    expect(res?.outcome).toBe('same')
    expect(res?.sentence).toMatch(/within noise/)
    expect(res?.sentence).toMatch(/schedule programs the same way/)
    expect(g.reg.state).toEqual(dw(2))
  })

  it('a test that started from a Vizor preset goes back to that preset, original kept', async () => {
    const g = rig(dw(2))
    await g.sched.applyPreset('longVariable')
    await second(g, rng(1), () => 20)
    await g.ab.start(GAME.id, 'responsive', 'steady')
    await play(g, () => 20)
    expect(g.reg.state).toEqual(dw(0x16))
    expect(await g.sched.original()).toEqual(dw(2))
    await g.sched.undo()
    expect(g.reg.state).toEqual(dw(2))
  })

  it('Stop, the game closing and the app quitting all put the value back', async () => {
    const stop = rig(dw(2))
    await second(stop, rng(1), () => 20)
    await stop.ab.start(GAME.id, 'original', 'steady')
    await play(stop, () => 20, { maxSeconds: PART_SECONDS + 3 })
    expect(stop.reg.state).toEqual(dw(0x28))
    await stop.ab.stop(GAME.id)
    expect(stop.reg.state).toEqual(dw(2))
    expect(stop.ab.snapshot(GAME.id).result).toMatchObject({ outcome: 'ended' })

    const exit = rig(dw(2))
    await second(exit, rng(1), () => 20)
    await exit.ab.start(GAME.id, 'original', 'steady')
    await play(exit, () => 20, {
      each: (s) => {
        if (s === PART_SECONDS + 10) exit.running.on = false
      }
    })
    expect(exit.reg.state).toEqual(dw(2))
    expect(exit.ab.snapshot(GAME.id).result?.sentence).toMatch(/Shooter closed/)

    const quit = rig(dw(2))
    await second(quit, rng(1), () => 20)
    await quit.ab.start(GAME.id, 'original', 'steady')
    await play(quit, () => 20, { maxSeconds: PART_SECONDS + 3 })
    expect(await quit.ab.shutdown()).toEqual([])
    expect(quit.reg.state).toEqual(dw(2))
  })

  it('a switch that fails ends the test and says why; the value is put back', async () => {
    const g = rig(dw(2))
    await second(g, rng(1), () => 20)
    await g.ab.start(GAME.id, 'original', 'steady')
    g.reg.failSet = 'The admin helper is not running.'
    await play(g, () => 20)
    const res = g.ab.snapshot(GAME.id).result
    expect(res?.outcome).toBe('ended')
    expect(res?.sentence).toMatch(/Switching to "Steady" failed.*admin helper/)
    g.reg.failSet = null
  })
})
