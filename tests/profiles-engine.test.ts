import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileEngine, type GameRef, type ProfileBackend } from '../src/main/profiles/engine'
import { startToast } from '../src/main/profiles/hooks'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'
import type { GateFeature } from '../src/shared/acgate'
import {
  appendLog,
  emptyProfile,
  lastRunOf,
  MAX_PROFILE_LOG,
  PROFILES_FILE,
  profileSettingsSchema,
  wantedCode,
  type ProfileLogEntry,
  type ProfileSettings,
  type ProfileRecordKind,
  type ProfileStepKind
} from '../src/shared/profiles'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-profiles-test-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

/** A PC in memory: one value per kind, worded like wantedCode. */
class FakePc {
  values: Record<ProfileRecordKind, string> = { // volmerge: a v2.4.38 `volumes` step can still be put back
    resolution: '1920 x 1080',
    filter: 'filter off',
    eye: 'eye off',
    mic: 'preset Natural',
    // profaudio: begin
    output: 'output Speakers',
    voice: 'voice off',
    volumes: 'discord.exe 100%',
    // profaudio: end
    boost: 'boost off',
    obs: 'obs', // obs
    cpu: 'cpu unchanged', // corepark
    eq: 'eq flat' // footeq
  }
  failApply: ProfileStepKind | null = null
  failUndo: ProfileStepKind | null = null
  failPlan: ProfileStepKind | null = null
  calls: string[] = []
  backend: ProfileBackend = {
    plan: async (kind, p) => {
      if (this.failPlan === kind) throw new Error(`${kind} cannot be done`)
      const after = wantedCode(kind, p)
      return { already: this.values[kind] === after, before: this.values[kind], after, afterText: after }
    },
    apply: async (kind, p) => {
      if (this.failApply === kind) throw new Error(`${kind} refused`)
      const before = this.values[kind]
      this.values[kind] = wantedCode(kind, p)
      this.calls.push(`apply ${kind}`)
      return { before }
    },
    undo: async (kind, token, afterRestart) => {
      if (this.failUndo === kind) throw new Error(`${kind} stuck`)
      this.values[kind] = String(token['before'])
      this.calls.push(`undo ${kind}${afterRestart ? ' (restart)' : ''}`)
      return null
    },
    current: async (kind) => this.values[kind]
  }
}

class FakeJournal implements ChangeRecorder {
  entries: (ChangeInput & { id: string; status: string })[] = []
  reverts: { target: string; ok: boolean }[] = []
  begin(c: ChangeInput): string {
    const id = `j${this.entries.length}`
    this.entries.push({ ...c, id, status: 'pending' })
    return id
  }
  applied(id: string): void {
    const e = this.entries.find((x) => x.id === id)
    if (e) e.status = 'applied'
  }
  failed(id: string): void {
    const e = this.entries.find((x) => x.id === id)
    if (e) e.status = 'failed'
  }
  discard(): void {}
  reverted(_s: string, target: string, o: { ok: boolean }): void {
    this.reverts.push({ target, ok: o.ok })
  }
  amended(): void {}
}

const ARC: GameRef = { id: 'arc', name: 'Arc Raiders' }
const VAL: GameRef = { id: 'val', name: 'Valorant' }

function full(): ProfileSettings {
  return {
    resolution: { width: 1440, height: 1080 },
    filter: { kind: 'look', look: 'vivid' },
    eye: { on: true, level: 40 },
    mic: 'Clear',
    // profaudio: begin
    output: { id: '{0.0.0.00000000}.{headset}', name: 'Headset' },
    voice: { on: true, preset: 'robot' },
    // profaudio: end
    boost: 'on'
  }
}

function make(pc: FakePc, journal = new FakeJournal(), skipped: GateFeature[] = []): { engine: ProfileEngine; journal: FakeJournal } {
  const engine = new ProfileEngine({
    filePath: path.join(dir, PROFILES_FILE),
    backend: pc.backend,
    recorder: journal,
    now: () => new Date('2026-12-06T12:00:00Z'),
    safeMode: true,
    log: () => undefined,
    gateSkipped: () => new Set(skipped)
  })
  return { engine, journal }
}

describe('game profiles: the shared module', () => {
  it('a profile with every choice "Don\'t change" is empty and valid', () => {
    expect(profileSettingsSchema.parse(emptyProfile())).toEqual(emptyProfile())
  })

  it("rejects a look that does not exist, a strength out of range, and a crosshair (the game's own field)", () => {
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), crosshair: { show: true, presetId: 'x' } }).success).toBe(false)
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), filter: { kind: 'look', look: 'normal' } }).success).toBe(false)
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), eye: { on: true, level: 101 } }).success).toBe(false)
  })

  it('keeps the log bounded, dropping the oldest lines', () => {
    const line = (i: number): ProfileLogEntry => ({ at: String(i), gameId: 'g', gameName: 'G', event: 'note', kind: null, detail: null })
    const log = appendLog(Array.from({ length: MAX_PROFILE_LOG }, (_, i) => line(i)), [line(9999)])
    expect(log).toHaveLength(MAX_PROFILE_LOG)
    expect(log[0]?.at).toBe('1')
    expect(log[log.length - 1]?.at).toBe('9999')
  })

  it('finds the last run of a game from its last start line', () => {
    const l = (gameId: string, event: ProfileLogEntry['event']): ProfileLogEntry => ({ at: '', gameId, gameName: gameId, event, kind: null, detail: null })
    const log = [l('a', 'start'), l('a', 'apply-failed'), l('a', 'end'), l('b', 'start'), l('a', 'start'), l('a', 'applied')]
    expect(lastRunOf(log, 'a').map((e) => e.event)).toEqual(['start', 'applied'])
    expect(lastRunOf(log, 'c')).toEqual([])
  })
})

describe('game profiles: the engine', () => {
  it('does nothing for a game without a profile', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    expect(await engine.gameStarted(ARC)).toBeNull()
    expect(pc.calls).toEqual([])
  })

  it('applies every chosen step in order, journals it first, and puts it all back in reverse when the game closes', async () => {
    const pc = new FakePc()
    const { engine, journal } = make(pc)
    engine.set(ARC.id, full())
    const before = { ...pc.values }
    const r = await engine.gameStarted(ARC)
    expect(r).toEqual({ applied: 7, failed: [], busyWith: null }) // profaudio: 7 steps (volmerge: no app volumes step)
    expect(pc.calls).toEqual(['apply resolution', 'apply filter', 'apply eye', 'apply mic', 'apply output', 'apply voice', 'apply boost'])
    expect(journal.entries.map((e) => [e.source, e.status])).toEqual(Array.from({ length: 7 }, () => ['profile', 'applied']))
    expect(engine.state().active?.steps).toHaveLength(7)

    pc.calls = []
    expect(await engine.gameExited(ARC)).toEqual([])
    expect(pc.calls).toEqual(['undo boost', 'undo voice', 'undo output', 'undo mic', 'undo eye', 'undo filter', 'undo resolution'])
    expect(pc.values).toEqual(before)
    expect(engine.state().active).toBeNull()
    expect(journal.reverts.every((x) => x.ok)).toBe(true)
    expect(engine.state().log[0]?.event).toBe('end')
  })

  it('leaves a step that is already as wanted alone and does not put it back', async () => {
    const pc = new FakePc()
    pc.values.resolution = '1440 x 1080'
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), resolution: { width: 1440, height: 1080 }, mic: 'Loud' })
    await engine.gameStarted(ARC)
    expect(pc.calls).toEqual(['apply mic'])
    expect(engine.state().log.some((e) => e.event === 'already' && e.kind === 'resolution')).toBe(true)
    pc.calls = []
    await engine.gameExited(ARC)
    expect(pc.calls).toEqual(['undo mic'])
  })

  it('logs and reports a step that fails to apply, and still applies the others', async () => {
    const pc = new FakePc()
    pc.failApply = 'eye'
    pc.failPlan = 'mic'
    const { engine, journal } = make(pc)
    engine.set(ARC.id, full())
    const r = await engine.gameStarted(ARC)
    expect(r?.failed.map((f) => f.kind)).toEqual(['eye', 'mic'])
    expect(r?.applied).toBe(5) // profaudio: 3 + output, voice
    expect(journal.entries.find((e) => e.target === 'game profile eye')?.status).toBe('failed')
    const failedLines = engine.state().log.filter((e) => e.event === 'apply-failed')
    expect(failedLines.map((e) => e.kind).sort()).toEqual(['eye', 'mic'])
    expect(failedLines.find((e) => e.kind === 'eye')?.detail).toBe('eye refused')
    expect(startToast(ARC, r)?.body).toContain('eye refused')
  })

  it('keeps a step that could not be put back listed as on, and "Try again" puts it back', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), resolution: { width: 1280, height: 720 }, mic: 'Max' })
    await engine.gameStarted(ARC)
    pc.failUndo = 'resolution'
    const problems = await engine.gameExited(ARC)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('resolution stuck')
    expect(pc.values.mic).toBe('preset Natural')
    expect(engine.state().active?.steps.map((s) => s.kind)).toEqual(['resolution'])
    expect(engine.state().log[0]?.event).toBe('restore-failed')

    pc.failUndo = null
    await engine.retry()
    expect(engine.state().active).toBeNull()
    expect(pc.values.resolution).toBe('1920 x 1080')
  })

  it('a step that stays stuck does not block the next game, and its original value comes back after it', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), resolution: { width: 1280, height: 720 } })
    engine.set(VAL.id, { ...emptyProfile(), resolution: { width: 1440, height: 1080 }, mic: 'Max' })
    await engine.gameStarted(ARC)
    pc.failUndo = 'resolution'
    await engine.gameExited(ARC)
    pc.failUndo = null
    expect(await engine.gameStarted(VAL)).toEqual({ applied: 2, failed: [], busyWith: null })
    expect(pc.values.resolution).toBe('1440 x 1080')
    expect(await engine.gameExited(VAL)).toEqual([])
    expect(pc.values.resolution).toBe('1920 x 1080')
    expect(engine.state().active).toBeNull()
  })

  it('a crash while a step is being applied is put back at the next start', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), mic: 'Max' })
    let reached: () => void = () => undefined
    const changed = new Promise<void>((r) => (reached = r))
    pc.backend.apply = (kind, p, _g, save) => {
      save({ before: pc.values[kind] })
      pc.values[kind] = wantedCode(kind, p)
      reached()
      return new Promise(() => undefined) // the app dies here
    }
    void engine.gameStarted(ARC)
    await changed
    await make(pc).engine.recoverOnStartup()
    expect(pc.values.mic).toBe('preset Natural')
  })

  it('first game wins: a second profiled game is not applied, and says why', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), mic: 'Clear' })
    engine.set(VAL.id, { ...emptyProfile(), mic: 'Max', resolution: { width: 1280, height: 960 } })
    await engine.gameStarted(ARC)
    const r = await engine.gameStarted(VAL)
    expect(r).toEqual({ applied: 0, failed: [], busyWith: 'Arc Raiders' })
    expect(startToast(VAL, r)?.title).toContain('Valorant')
    expect(pc.values.mic).toBe('preset Clear')
    expect(pc.values.resolution).toBe('1920 x 1080')
    // The second game closing does not touch the first game's profile.
    expect(await engine.gameExited(VAL)).toEqual([])
    expect(pc.values.mic).toBe('preset Clear')
    await engine.gameExited(ARC)
    expect(pc.values.mic).toBe('preset Natural')
  })

  it('puts a profile left on by a crash back at the next start (a new engine on the same file)', async () => {
    const pc = new FakePc()
    const first = make(pc).engine
    first.set(ARC.id, { ...emptyProfile(), resolution: { width: 1440, height: 1080 }, eye: { on: false } })
    pc.values.eye = 'eye on 50'
    await first.gameStarted(ARC)
    expect(pc.values.resolution).toBe('1440 x 1080')
    // The app stops here without the game exit. Next start:
    pc.calls = []
    const second = make(pc).engine
    const r = await second.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(r.notes).toHaveLength(1)
    expect(pc.calls).toEqual(['undo eye (restart)', 'undo resolution (restart)'])
    expect(pc.values.resolution).toBe('1920 x 1080')
    expect(pc.values.eye).toBe('eye on 50')
    expect(second.state().active).toBeNull()
    expect(second.state().log.filter((e) => e.event === 'recovered')).toHaveLength(2)
  })

  it('puts everything back on quit', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), mic: 'Broadcast' })
    await engine.gameStarted(ARC)
    expect(await engine.shutdown()).toEqual([])
    expect(pc.values.mic).toBe('preset Natural')
  })

  it("skips a step the game's anti-cheat blocks, and logs it", async () => {
    const pc = new FakePc()
    const { engine } = make(pc, new FakeJournal(), ['mic-engine'])
    engine.set(ARC.id, { ...emptyProfile(), mic: 'Max', resolution: { width: 1440, height: 1080 } })
    await engine.gameStarted(ARC)
    expect(pc.calls).toEqual(['apply resolution'])
    expect(engine.state().log.find((e) => e.kind === 'mic')?.event).toBe('blocked')
  })

  it('a game that closes while its start is still running waits for it, then puts it back', async () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), mic: 'Clear' })
    const start = engine.gameStarted(ARC)
    const exit = engine.gameExited(ARC)
    await Promise.all([start, exit])
    expect(pc.calls).toEqual(['apply mic', 'undo mic'])
    expect(engine.state().active).toBeNull()
  })

  it('undoes one step from the History tab and keeps the rest on', async () => {
    const pc = new FakePc()
    const { engine, journal } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), mic: 'Clear', resolution: { width: 1440, height: 1080 } })
    await engine.gameStarted(ARC)
    const micEntry = journal.entries.find((e) => e.target === 'game profile mic')
    const asJournal = { ...micEntry, at: '', persistent: false } as unknown as Parameters<ProfileEngine['undoEntry']>[0]
    expect(engine.hasRecord(asJournal)).toBe(true)
    expect(await engine.currentFor(asJournal)).toBe('preset Clear')
    await engine.undoEntry(asJournal)
    expect(pc.values.mic).toBe('preset Natural')
    expect(engine.state().active?.steps.map((s) => s.kind)).toEqual(['resolution'])
  })

  it('an all "Don\'t change" profile removes the game\'s profile', () => {
    const pc = new FakePc()
    const { engine } = make(pc)
    engine.set(ARC.id, { ...emptyProfile(), boost: 'on' })
    expect(engine.state().profiles[ARC.id]).toBeDefined()
    engine.set(ARC.id, emptyProfile())
    expect(engine.state().profiles[ARC.id]).toBeUndefined()
  })

  it('refuses a profile that is not valid', () => {
    const { engine } = make(new FakePc())
    expect(() => engine.set(ARC.id, { ...emptyProfile(), mic: 'Loudest' } as unknown as ProfileSettings)).toThrow()
  })
})
