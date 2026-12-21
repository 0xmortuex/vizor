/** gameupdate: "updated right before", the slow rule, the note and the once-per-update notification. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gameUpdateNote, isSlow, updatedBefore } from '../src/shared/gameupdate'
import { emptyApplied, type SessionRecord, type SessionSummary } from '../src/shared/sessions'
import { SessionsService } from '../src/main/sessions/service'
import type { CrashInfo } from '../src/shared/crash'
import type { GameProfile } from '../src/shared/schemas'
import { legacyDefaultData } from './legacy-data'

const OLD = '2026-12-01T10:00:00.000Z'
const NEW = '2026-12-10T10:00:00.000Z'
const crash: CrashInfo = { at: '2026-12-16T20:14:00.000Z', module: 'x.dll', modulePath: '', code: '' }

function summary(avgFps: number | null): SessionSummary {
  return { frames: 1000, avgFps, low1Fps: null, low01Fps: null, spikes: 0, maxFrametimeMs: null, avgCpuLoad: null, avgGpuLoad: null }
}

/** Session n of Roblox, a day apart; `exe` is its program file's time (size 100). */
function s(n: number, over: { fps?: number | null; exe?: string; size?: number; crashed?: boolean; gameId?: string } = {}): SessionRecord {
  const day = String(n + 1).padStart(2, '0')
  return {
    id: `s${n}`,
    gameId: over.gameId ?? 'roblox',
    gameName: 'Roblox',
    exe: 'RobloxPlayerBeta.exe',
    startedAt: `2026-12-${day}T19:00:00.000Z`,
    endedAt: `2026-12-${day}T20:00:00.000Z`,
    durationMs: 3_600_000,
    applied: emptyApplied(),
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: over.fps === undefined ? summary(100) : over.fps === null ? null : summary(over.fps),
    ...(over.exe !== undefined ? { context: { exeModified: over.exe, exeSize: over.size ?? 100 } } : {}),
    ...(over.crashed ? { crash } : {})
  }
}

describe('updated right before', () => {
  it('the program file time or size differs from the last earlier session that read it', () => {
    expect(updatedBefore([s(0, { exe: OLD })], s(1, { exe: NEW }))).toBe(true)
    expect(updatedBefore([s(0, { exe: OLD })], s(1, { exe: OLD, size: 200 }))).toBe(true)
    expect(updatedBefore([s(0, { exe: OLD })], s(1, { exe: OLD }))).toBe(false)
    // a session that could not read the file is skipped, not a change
    expect(updatedBefore([s(0, { exe: OLD }), s(1)], s(2, { exe: NEW }))).toBe(true)
  })

  it('nothing to compare against is never an update', () => {
    expect(updatedBefore([], s(0, { exe: NEW }))).toBe(false)
    expect(updatedBefore([s(0)], s(1, { exe: NEW }))).toBe(false)
    expect(updatedBefore([s(0, { exe: OLD })], s(1))).toBe(false)
  })
})

describe('slow session', () => {
  const three = [s(0, { fps: 100 }), s(1, { fps: 90 }), s(2, { fps: 110 })] // median 100

  it('average FPS at least 20 % below the median of the earlier sessions', () => {
    expect(isSlow(three, s(3, { fps: 80 }))).toBe(true)
    expect(isSlow(three, s(3, { fps: 81 }))).toBe(false)
  })

  it('needs 3 earlier sessions with FPS data; sessions without it do not count', () => {
    expect(isSlow(three.slice(0, 2), s(3, { fps: 10 }))).toBe(false)
    expect(isSlow([...three.slice(0, 2), s(2, { fps: null })], s(3, { fps: 10 }))).toBe(false)
    expect(isSlow(three, s(3, { fps: null }))).toBe(false)
  })

  it('sessions under 5 minutes are never slow and never the comparison', () => {
    const short = (r: SessionRecord): SessionRecord => ({ ...r, durationMs: 60_000 })
    expect(isSlow(three, short(s(3, { fps: 30 })))).toBe(false)
    expect(isSlow([...three.slice(0, 2), short(s(2, { fps: 110 }))], s(3, { fps: 30 }))).toBe(false)
  })
})

describe('the note', () => {
  const history = [s(0, { exe: OLD }), s(1, { exe: OLD }), s(2, { exe: OLD })]

  it('a crash right after an update, and it ran fine before', () => {
    const now = s(3, { exe: NEW, crashed: true })
    expect(gameUpdateNote([...history, now], now)).toEqual({ kind: 'crash', updatedAt: NEW, ranFine: true, notify: true })
  })

  it('a slow session right after an update; other games and the order do not matter', () => {
    const now = s(3, { exe: NEW, fps: 50 })
    expect(gameUpdateNote([now, s(9, { gameId: 'other', exe: NEW }), ...history.reverse()], now)).toMatchObject({ kind: 'slow', ranFine: true })
  })

  it('no note without an update, or without a problem', () => {
    const fine = s(3, { exe: NEW })
    expect(gameUpdateNote([...history, fine], fine)).toBeNull()
    const crashedSame = s(3, { exe: OLD, crashed: true })
    expect(gameUpdateNote([...history, crashedSame], crashedSame)).toBeNull()
  })

  it('"ran fine before" only when the previous session neither crashed nor was slow', () => {
    const now = s(3, { exe: NEW, crashed: true })
    const prevCrashed = [s(0, { exe: OLD }), s(1, { exe: OLD }), s(2, { exe: OLD, crashed: true })]
    expect(gameUpdateNote([...prevCrashed, now], now)?.ranFine).toBe(false)
    const prevSlow = [s(0, { exe: OLD }), s(1, { exe: OLD }), s(2, { exe: OLD }), s(3, { exe: OLD, fps: 50 })]
    const after = s(4, { exe: NEW, crashed: true })
    expect(gameUpdateNote([...prevSlow, after], after)?.ranFine).toBe(false)
  })

  it('notifies once per update: a program file seen before was already told about', () => {
    const list = [s(0, { exe: OLD }), s(1, { exe: NEW, crashed: true }), s(2, { exe: OLD }), s(3, { exe: NEW, crashed: true })]
    expect(gameUpdateNote(list, list[1] as SessionRecord)?.notify).toBe(true)
    expect(gameUpdateNote(list, list[3] as SessionRecord)?.notify).toBe(false)
    // the next session on the same file is not "right after" any more
    const later = s(4, { exe: NEW, crashed: true })
    expect(gameUpdateNote([...list, later], later)).toBeNull()
  })
})

describe('the service tells when no crash was found', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-gameupdate-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  function game(): GameProfile {
    const base = legacyDefaultData().games[0]
    if (!base) throw new Error('no default game')
    return { ...base, id: 'roblox', name: 'Roblox', exe: 'RobloxPlayerBeta.exe' }
  }
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  function run(found: CrashInfo | null | undefined): Promise<{ noCrash: string[]; crashes: string[] }> {
    const noCrash: string[] = []
    const crashes: string[] = []
    let seq = 0
    const svc = new SessionsService({
      filePath: path.join(dir, `sessions-${String(found?.module ?? found)}.json`), // one file per run
      safeMode: false,
      now: () => Date.parse('2026-12-16T19:00:00.000Z'),
      newId: () => `s-${seq++}`,
      emit: () => undefined,
      chooseExportPath: () => Promise.resolve(null),
      ...(found !== undefined ? { findCrash: () => Promise.resolve(found) } : {}),
      onCrash: (rec) => crashes.push(rec.id),
      onNoCrash: (rec) => noCrash.push(rec.id)
    })
    svc.gameStarted(game(), emptyApplied())
    svc.gameExited(game(), emptyApplied(), [])
    return settle().then(() => ({ noCrash, crashes }))
  }

  it('no crash found, or no crash finder: onNoCrash; a crash: only onCrash', async () => {
    expect(await run(null)).toEqual({ noCrash: ['s-0'], crashes: [] })
    expect(await run(undefined)).toEqual({ noCrash: ['s-0'], crashes: [] })
    expect(await run(crash)).toEqual({ noCrash: [], crashes: ['s-0'] })
  })
})
