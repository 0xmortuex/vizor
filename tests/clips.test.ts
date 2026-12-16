/** clips: the averaging/threshold rule, the watcher (30 s reads, once per run), once per game across restarts, the session field. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLIPS_MIN_PCT, ClipsTally, createDefaultClipsFile, takeTell } from '../src/shared/clips'
import { ClipsWatcher, cpuTimesOf, findClips, fixtureClips } from '../src/main/clips/watcher'
import { ClipsStore } from '../src/main/clips/store'
import { SessionsService } from '../src/main/sessions/service'
import { emptyApplied, sessionSchema } from '../src/shared/sessions'
import { legacyDefaultData } from './legacy-data'

const S = 1000

/** Reads every `step` ms for `ms`, the recorder (PID 7) busy at `pct` % of a core. */
function run(tally: ClipsTally, pct: number, ms: number, step = 30 * S, from = 0): void {
  for (let at = from; at <= from + ms; at += step) tally.push(at, new Map([[7, ((at - from) * pct) / 100]]))
}

describe('the rule', () => {
  it('averages CPU time over the time it ran', () => {
    const t = new ClipsTally()
    run(t, 56, 5 * 60 * S)
    expect(t.judge()).toEqual({ cpuPct: 56 })
  })

  it('needs at least one minute of running', () => {
    const t = new ClipsTally()
    run(t, 80, 30 * S)
    expect(t.judge()).toBeNull()
    t.push(60 * S, new Map([[7, 48 * S]]))
    expect(t.judge()).toEqual({ cpuPct: 80 })
  })

  it('ignores a recorder under the threshold', () => {
    const t = new ClipsTally()
    run(t, CLIPS_MIN_PCT - 1, 10 * 60 * S)
    expect(t.judge()).toBeNull()
    const u = new ClipsTally()
    run(u, CLIPS_MIN_PCT, 10 * 60 * S)
    expect(u.judge()).toEqual({ cpuPct: CLIPS_MIN_PCT })
  })

  it('does not count a stretch it was not running, a long gap or a new process', () => {
    const t = new ClipsTally()
    t.push(0, new Map([[7, 0]]))
    t.push(30 * S, new Map([[7, 15 * S]])) // 50 %
    t.push(60 * S, new Map()) // closed
    t.push(90 * S, new Map([[8, 100 * S]])) // a new process: its earlier CPU is unknown
    t.push(10 * 60 * S, new Map([[8, 100 * S]])) // a gap (PC asleep)
    t.push(10 * 60 * S + 30 * S, new Map([[8, 115 * S]])) // 50 %
    expect(t.judge()).toEqual({ cpuPct: 50 }) // 30 s + 30 s counted
  })

  it('sums several recorder processes', () => {
    const t = new ClipsTally()
    for (let at = 0; at <= 120 * S; at += 30 * S) t.push(at, new Map([[1, at * 0.2], [2, at * 0.1]]))
    expect(t.judge()).toEqual({ cpuPct: 30 })
  })
})

describe('the watcher', () => {
  it('reads every 30 s only while a game runs, tells once per run and hands the note over', () => {
    let now = 0
    let games: { gameId: string; name: string }[] = []
    let reads = 0
    const over: string[] = []
    const fix = fixtureClips(40, () => now)
    const w = new ClipsWatcher({
      now: () => now,
      running: () => games,
      find: fix.find,
      cpuTimes: (pids) => {
        reads++
        return fix.cpuTimes(pids)
      },
      onOver: (g, note) => over.push(`${g.gameId}:${note.cpuPct}`),
      report: (m) => {
        throw new Error(m)
      }
    })
    for (; now < 60 * S; now += 2 * S) w.onSnapshot([])
    expect(reads).toBe(0) // no game
    games = [{ gameId: 'roblox', name: 'Roblox' }]
    const from = now
    for (; now <= from + 5 * 60 * S; now += 2 * S) w.onSnapshot([])
    expect(reads).toBe(11) // every 30 s, not every 2 s list
    expect(over).toEqual(['roblox:40']) // once, after the first minute
    expect(w.noteFor('roblox')).toEqual({ cpuPct: 40 })
    expect(w.noteFor('roblox')).toBeNull() // forgotten
  })

  it('says a failed read once', () => {
    let now = 0
    const said: string[] = []
    const w = new ClipsWatcher({ now: () => now, running: () => [{ gameId: 'g', name: 'G' }], find: findClips, cpuTimes: cpuTimesOf(() => null), onOver: () => undefined, report: (m) => said.push(m) })
    for (; now < 3 * 60 * S; now += 2 * S) w.onSnapshot([{ pid: 9, name: 'Discord_Clips.exe' }, { pid: 10, name: 'roblox.exe' }])
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('9')
  })

  it('says it when one of several recorder processes cannot be read', () => {
    let now = 0
    const said: string[] = []
    const w = new ClipsWatcher({ now: () => now, running: () => [{ gameId: 'g', name: 'G' }], find: findClips, cpuTimes: cpuTimesOf((pid) => (pid === 9 ? now / 2 : null)), onOver: () => undefined, report: (m) => said.push(m) })
    for (; now < 3 * 60 * S; now += 2 * S) w.onSnapshot([{ pid: 9, name: 'discord_clips.exe' }, { pid: 11, name: 'discord_clips.exe' }])
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('11')
    expect(said[0]).not.toContain('9')
  })

  it('refuses a fixture that is not a percent', () => {
    expect(() => fixtureClips(Number('lots'), () => 0)).toThrow(/VIZOR_CLIPS_FIXTURE/)
  })
})

describe('once per game', () => {
  it('tells each game once, remembered across restarts', () => {
    const f = createDefaultClipsFile()
    const told = takeTell(f, 'roblox')
    expect(told?.told).toEqual(['roblox'])
    expect(takeTell(told ?? f, 'roblox')).toBeNull()

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-clips-'))
    try {
      const file = path.join(dir, 'discord-clips.json')
      expect(new ClipsStore(file).tell('roblox')).toBe(true)
      const again = new ClipsStore(file) // the app started again
      expect(again.tell('roblox')).toBe(false)
      expect(again.tell('cs2')).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the session record', () => {
  it('keeps the note through a save and a reload; older records without it still read', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-clips-'))
    try {
      const now = Date.parse('2026-12-17T18:00:00.000Z')
      const base = legacyDefaultData().games[0]
      if (!base) throw new Error('no default game')
      const game = { ...base, id: 'roblox', name: 'Roblox', exe: 'RobloxPlayerBeta.exe' }
      const file = path.join(dir, 'sessions.json')
      const sessions = new SessionsService({ filePath: file, safeMode: false, now: () => now, newId: () => 's-1', emit: () => undefined, chooseExportPath: async () => null, clipsFor: (id) => (id === 'roblox' ? { cpuPct: 56 } : null) })
      sessions.gameStarted(game, emptyApplied())
      sessions.gameExited(game, emptyApplied(), [])
      const again = new SessionsService({ filePath: file, safeMode: false, now: () => now, newId: () => 's-2', emit: () => undefined, chooseExportPath: async () => null })
      expect(again.loadError).toBeNull()
      const rec = again.snapshot().sessions[0]
      expect(rec?.clips).toEqual({ cpuPct: 56 })
      const older = { ...rec }
      delete older.clips
      expect(sessionSchema.safeParse(older).success).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
