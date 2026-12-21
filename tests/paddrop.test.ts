/** paddrop: what counts as a drop, how often slots are read, the watcher per game and the session record. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_PAD_DROPS, PAD_BACK_MS, PadDropTracker, padDropNoteSchema, type PadDrop } from '../src/shared/paddrop'
import { PadDropWatcher } from '../src/main/paddrop/watcher'
import { SessionsService } from '../src/main/sessions/service'
import { sessionsToCsv } from '../src/shared/sessions-logic'
import { emptyApplied } from '../src/shared/sessions'
import { legacyDefaultData } from './legacy-data'

/** Looks once a second from `from` to `to` (seconds, inclusive); `on` says which slots hold a controller then. */
function run(tracker: PadDropTracker, from: number, to: number, on: (sec: number) => number[]): PadDrop[] {
  const drops: PadDrop[] = []
  for (let s = from; s <= to; s++) drops.push(...tracker.tick(s * 1000, (slot) => on(s).includes(slot)))
  return drops
}

describe('what counts as a drop', () => {
  it('is nothing while a controller stays connected, or when none is', () => {
    expect(run(new PadDropTracker(), 0, 60, () => [0])).toEqual([])
    expect(run(new PadDropTracker(), 0, 60, () => [])).toEqual([])
  })

  it('is a controller that goes and comes back in the same slot', () => {
    expect(run(new PadDropTracker(), 0, 60, (s) => (s >= 10 && s < 13 ? [] : [0]))).toEqual([{ slot: 0, at: 10_000, backMs: 3000 }])
    expect(run(new PadDropTracker(), 0, 60, (s) => (s < 10 ? [0] : [1]))).toEqual([])
  })

  it('is not one that never comes back, or only after more than 2 minutes', () => {
    expect(run(new PadDropTracker(), 0, 600, (s) => (s < 10 ? [0] : []))).toEqual([])
    expect(run(new PadDropTracker(), 0, 200, (s) => (s >= 10 && s < 131 ? [] : [0]))).toEqual([])
    expect(run(new PadDropTracker(), 0, 200, (s) => (s >= 10 && s < 130 ? [] : [0]))).toEqual([{ slot: 0, at: 10_000, backMs: PAD_BACK_MS }])
  })

  it('counts again after a long absence', () => {
    expect(run(new PadDropTracker(), 0, 300, (s) => ((s >= 10 && s < 150) || (s >= 200 && s < 202) ? [] : [0]))).toEqual([{ slot: 0, at: 200_000, backMs: 2000 }])
  })

  it('keeps two controllers apart', () => {
    const drops = run(new PadDropTracker(), 0, 60, (s) => [...(s >= 10 && s < 20 ? [] : [0]), ...(s >= 12 && s < 14 ? [] : [1])])
    expect(drops).toEqual([
      { slot: 1, at: 12_000, backMs: 2000 },
      { slot: 0, at: 10_000, backMs: 10_000 }
    ])
  })

  it('does not count a controller connected mid-session, but does count its later drop', () => {
    expect(run(new PadDropTracker(), 0, 60, (s) => (s < 22 || (s >= 40 && s < 41) ? [] : [2]))).toEqual([{ slot: 2, at: 40_000, backMs: 1000 }])
  })

  it('starts over after the PC slept, or when its clock went back', () => {
    const tracker = new PadDropTracker()
    run(tracker, 0, 10, () => [0])
    run(tracker, 11, 12, () => [])
    expect(run(tracker, 60, 70, () => [0])).toEqual([])
    run(tracker, 71, 72, () => [])
    expect(run(tracker, 5, 15, () => [0])).toEqual([])
  })
})

describe('how often a slot is read', () => {
  it('reads connected and just-dropped slots every second, empty ones every 5 s', () => {
    const reads = [0, 0, 0, 0]
    const tracker = new PadDropTracker()
    for (let s = 0; s < 20; s++) {
      tracker.tick(s * 1000, (slot) => {
        reads[slot] = (reads[slot] ?? 0) + 1
        return slot === 0 || (slot === 1 && s < 7)
      })
    }
    expect(reads).toEqual([20, 20, 4, 4])
  })

  it('treats a slot as empty again once its controller was gone for 2 minutes', () => {
    let reads = 0
    const tracker = new PadDropTracker()
    const look = (from: number, to: number): void => {
      for (let s = from; s < to; s++) tracker.tick(s * 1000, (slot) => (slot === 0 && reads++, slot === 0 && s < 1))
    }
    look(0, 125)
    reads = 0
    look(125, 145)
    expect(reads).toBe(4)
  })
})

describe('the watcher', () => {
  function setup(): { w: PadDropWatcher; problems: string[]; state: { sec: number; games: string[]; on: number[]; error: string | null; reads: number }; ticks: (n: number) => void } {
    const state = { sec: 0, games: [] as string[], on: [0], error: null as string | null, reads: 0 }
    const problems: string[] = []
    const w = new PadDropWatcher({
      now: () => state.sec * 1000,
      running: () => state.games.map((gameId) => ({ gameId })),
      connected: (slot) => {
        state.reads++
        if (state.error) throw new Error(state.error)
        return state.on.includes(slot)
      },
      report: (m) => problems.push(m)
    })
    const ticks = (n: number): void => {
      for (let i = 0; i < n; i++, state.sec++) w.tick()
    }
    return { w, problems, state, ticks }
  }

  it('reads nothing without a running game, and hands a note over once', () => {
    const { w, state, ticks } = setup()
    ticks(10)
    expect(state.reads).toBe(0)
    state.games = ['a']
    ticks(5)
    state.on = []
    ticks(3)
    state.on = [0]
    ticks(5)
    expect(w.noteFor('a')).toEqual({ drops: [{ slot: 0, at: 15_000, backMs: 3000 }] })
    expect(w.noteFor('a')).toBeNull()
  })

  it('gives each of two running games only the drops of its own time, with one read for both', () => {
    const { w, state, ticks } = setup()
    const drop = (): void => {
      state.on = []
      ticks(2)
      state.on = [0]
      ticks(2)
    }
    state.games = ['a']
    ticks(3)
    drop()
    state.on = []
    ticks(1) // dropped before b starts, back after
    state.games = ['a', 'b']
    ticks(1)
    state.on = [0]
    ticks(2)
    drop()
    state.on = [0, 1, 2, 3]
    ticks(6)
    state.reads = 0
    ticks(1)
    expect(state.reads).toBe(4)
    expect(w.noteFor('a')?.drops).toHaveLength(3)
    expect(w.noteFor('b')?.drops).toHaveLength(1)
  })

  it('reports a failed read once per game run and reads no more for that run, keeping what it had', () => {
    const { w, problems, state, ticks } = setup()
    state.games = ['a']
    ticks(3)
    state.on = []
    ticks(1)
    state.on = [0]
    ticks(2)
    state.error = 'answered 5'
    ticks(20)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('answered 5')
    state.reads = 0
    state.error = null
    ticks(20)
    expect(state.reads).toBe(0)
    expect(w.noteFor('a')?.drops).toHaveLength(1)
    // The next run reads again.
    state.games = []
    ticks(1)
    state.games = ['a']
    ticks(1)
    expect(state.reads).toBeGreaterThan(0)
  })

  it('forgets a run no session took', () => {
    const { w, state, ticks } = setup()
    state.games = ['a']
    ticks(3)
    state.on = []
    ticks(1)
    state.on = [0]
    ticks(2)
    state.games = []
    ticks(70)
    expect(w.noteFor('a')).toBeNull()
  })

  it('keeps at most as many drops as a session may store', () => {
    const { w, state, ticks } = setup()
    state.games = ['a']
    for (let i = 0; i < MAX_PAD_DROPS + 5; i++) {
      state.on = [0]
      ticks(1)
      state.on = []
      ticks(1)
    }
    expect(padDropNoteSchema.parse(w.noteFor('a')).drops).toHaveLength(MAX_PAD_DROPS)
  })
})

describe('the session record', () => {
  it('stores the drops, loads them again, and leaves them out of the CSV; a session without drops has no field', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-paddrop-'))
    try {
      let now = Date.parse('2026-12-21T18:00:00.000Z')
      const base = legacyDefaultData().games[0]
      if (!base) throw new Error('no default game')
      const filePath = path.join(dir, 'sessions.json')
      const note = { drops: [{ slot: 0, at: now + 60_000, backMs: 3000 }] }
      let seq = 0
      const deps = { filePath, safeMode: false, now: () => now, newId: () => `s-${seq++}`, emit: () => undefined, chooseExportPath: async () => null }
      const sessions = new SessionsService({ ...deps, padDropsFor: (id) => (id === 'a' ? note : null) })
      for (const id of ['a', 'b']) {
        const game = { ...base, id, name: id, exe: `${id}.exe` }
        sessions.gameStarted(game, emptyApplied())
        now += 600_000
        sessions.gameExited(game, emptyApplied(), [])
      }
      const again = new SessionsService(deps)
      expect(again.loadError).toBeNull()
      const list = again.snapshot().sessions
      expect(list.find((s) => s.gameId === 'a')?.padDrops).toEqual(note)
      const without = list.find((s) => s.gameId === 'b')
      expect(without).toBeDefined()
      expect(without).not.toHaveProperty('padDrops')
      expect(sessionsToCsv(list)).toBe(sessionsToCsv(list.map(({ padDrops: _drops, ...s }) => s)))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
