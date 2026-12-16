/**
 * Plan F: the driver before/after verdict (the rule, the two drivers as runs in time, warm-ups left out, the
 * Doctor row) and the shader warm-up (a clean or a driver change marks the next session of each game once;
 * warm-ups are left out of the weekly recap).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { compareRuns, driverVerdict, driverVerdictCheck } from '../src/shared/driver-verdict'
import { i18nFor } from '../src/shared/i18n'
import { emptyApplied, type SessionRecord } from '../src/shared/sessions'
import { SHADERDRIVER_FILE, SHADERDRIVER_MIGRATIONS, shaderDriverFileSchema } from '../src/shared/shaderdriver'
import { ShaderDriverService } from '../src/main/shaderdriver/service'
import { SessionsService } from '../src/main/sessions/service'
import { buildWeeklyRecap } from '../src/shared/weekly-recap'
import type { Recap } from '../src/shared/recap'
import type { GameProfile } from '../src/shared/schemas'
import { legacyDefaultData } from './legacy-data'

const t = i18nFor('en').t
const H = 3_600_000
let seq = 0
let clock = Date.parse('2026-11-01T18:00:00.000Z')

function sess(gameId: string, driver: string, avgFps: number, low1Fps: number, warmup = false): SessionRecord {
  clock += 2 * H
  return {
    id: `s-${seq++}`,
    gameId,
    gameName: gameId.toUpperCase(),
    exe: `${gameId}.exe`,
    startedAt: new Date(clock).toISOString(),
    endedAt: new Date(clock + H).toISOString(),
    durationMs: H,
    applied: emptyApplied(),
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: { frames: 50_000, avgFps, low1Fps, low01Fps: null, spikes: 0, maxFrametimeMs: null, avgCpuLoad: null, avgGpuLoad: null },
    context: { gpuDriver: driver },
    ...(warmup ? { warmup: true as const } : {})
  }
}

describe('compareRuns (the rule)', () => {
  it('needs 3 sessions on each side', () => {
    expect(compareRuns([100, 100], [80, 80, 80])).toBeNull()
  })
  it('a steady 11% drop is real', () => {
    expect(compareRuns([100, 101, 99, 100], [89, 90, 88, 89])).toEqual({ change: expect.closeTo(-0.11, 2), real: true })
  })
  it('under 5% is never real, however steady', () => {
    expect(compareRuns([100, 100, 100], [96, 96, 96])?.real).toBe(false)
  })
  it('a 10% drop inside a wide session-to-session spread is not real', () => {
    expect(compareRuns([60, 140, 100], [50, 130, 90])?.real).toBe(false)
  })
})

describe('driverVerdict', () => {
  it('compares the newest driver with the one before; warm-ups are left out; games on one driver only are not listed', () => {
    const old = ['cs2', 'val', 'elden'].flatMap((g) => [0, 1, 2].map((i) => sess(g, '590.12', 100 + i, 60 + i)))
    const fresh = [
      sess('cs2', '591.44', 40, 10, true), // the warm-up: would drag both averages down
      ...[0, 1, 2].map((i) => sess('cs2', '591.44', 100 + i, 53 + i)), // 1% lows ≈ −11%
      ...[0, 1, 2].map((i) => sess('val', '591.44', 101 + i, 60 + i)), // ±1%
      sess('elden', '591.44', 100, 60), // only one session after
      ...[0, 1, 2].map((i) => sess('new', '591.44', 100 + i, 60 + i)) // never played on 590.12
    ]
    const v = driverVerdict([...fresh, ...old].reverse())
    expect(v).toMatchObject({ from: '590.12', to: '591.44' })
    expect(v?.games.map((g) => [g.gameId, g.before, g.after, g.verdict])).toEqual([
      ['cs2', 3, 3, { kind: 'worse', metric: 'low1Fps', pct: -11 }],
      ['val', 3, 3, { kind: 'same', pct: 1 }],
      ['elden', 3, 1, { kind: 'few' }]
    ])
    const row = driverVerdictCheck(t, v)
    expect(row).toMatchObject({ id: 'driver-verdict', status: 'warn', title: 'Driver 591.44 is slower in CS2' })
    expect(row?.detail).toContain('1% lows 11% lower than on 590.12 (3 sessions before, 3 after)')
  })

  it('after a rollback only the sessions since the switch back count; no row without a real change', () => {
    const list = [
      ...[0, 1, 2].map(() => sess('cs2', '590.12', 50, 20)), // the earlier run on 590.12: not part of this comparison
      ...[0, 1, 2].map(() => sess('cs2', '591.44', 100, 60)),
      ...[0, 1, 2].map(() => sess('cs2', '590.12', 100, 60))
    ]
    const v = driverVerdict(list)
    expect(v).toMatchObject({ from: '591.44', to: '590.12', games: [{ before: 3, after: 3, verdict: { kind: 'same', pct: 0 } }] })
    expect(driverVerdictCheck(t, v)).toBeNull()
  })

  it('no comparison without sessions on two drivers', () => {
    expect(driverVerdict([sess('cs2', '591.44', 100, 60)])).toBeNull()
    expect(driverVerdictCheck(t, null)).toBeNull()
  })
})

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function game(id: string): GameProfile {
  const base = legacyDefaultData().games[0]
  if (!base) throw new Error('no default game')
  return { ...base, id, name: id, exe: `${id}.exe` }
}

describe('shader warm-up', () => {
  function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-warmup-'))
    dirs.push(dir)
    const shader = new ShaderDriverService({ filePath: path.join(dir, SHADERDRIVER_FILE), playing: () => false, notify: () => undefined, log: () => undefined })
    const toasts: string[] = []
    let now = Date.parse('2026-12-01T18:00:00.000Z')
    const sessions = new SessionsService({
      filePath: path.join(dir, 'sessions.json'),
      safeMode: false,
      now: () => (now += 10 * 60_000),
      newId: () => `s-${seq++}`,
      emit: () => undefined,
      chooseExportPath: async () => null,
      warmupStart: (g) => {
        const reason = shader.warmupStart(g.id)
        if (reason) toasts.push(`${g.id}:${reason}`)
        return reason !== null
      }
    })
    const play = (id: string): void => {
      sessions.gameStarted(game(id), emptyApplied())
      sessions.gameExited(game(id), emptyApplied(), [])
    }
    const marks = (): string[] => [...sessions.snapshot().sessions].reverse().map((s) => `${s.gameId}${s.warmup ? '*' : ''}`)
    return { shader, sessions, toasts, play, marks }
  }

  it('after a clean, the next session of each game is marked once; nothing before a clean', () => {
    const s = setup()
    s.play('cs2')
    s.shader.cleaned()
    s.play('cs2')
    s.play('cs2')
    s.play('val')
    expect(s.marks()).toEqual(['cs2', 'cs2*', 'cs2', 'val*'])
    expect(s.toasts).toEqual(['cs2:clean', 'val:clean'])
    s.shader.cleaned() // a new clean starts the warm-ups again
    s.play('cs2')
    expect(s.marks().at(-1)).toBe('cs2*')
  })

  it('a driver change (not the first baseline read) starts the warm-ups too', () => {
    const s = setup()
    s.shader.seen('590.12')
    s.play('cs2')
    s.shader.seen('591.44')
    s.play('cs2')
    expect(s.marks()).toEqual(['cs2', 'cs2*'])
    expect(s.toasts).toEqual(['cs2:driver'])
  })

  it('a version 1 file upgrades with no warm-up waiting', () => {
    expect(shaderDriverFileSchema.parse(SHADERDRIVER_MIGRATIONS[1]?.({ version: 1, lastSeen: '590.12', note: null, notify: false }))).toEqual({ version: 2, lastSeen: '590.12', note: null, notify: false, warmup: null })
  })

  it('a warm-up counts as play time but not in the weekly FPS or stutter score', () => {
    const at = (d: number): number => new Date(2026, 11, d, 20).getTime() // Mon 7 .. Sun 13 is last week from Wed 16
    const base = sess('cs2', '591.44', 100, 60)
    const mk = (id: string, start: number, fps: number, warmup: boolean): SessionRecord => ({ ...base, id, startedAt: new Date(start).toISOString(), endedAt: new Date(start + H).toISOString(), summary: base.summary && { ...base.summary, avgFps: fps }, ...(warmup ? { warmup: true as const } : {}) })
    const recap = (sessionId: string, start: number, score: number): Recap => ({ sessionId, startedAt: new Date(start).toISOString(), endedAt: new Date(start + H).toISOString(), bound: { stutter: { score, minutes: 60 } } }) as unknown as Recap
    const sessions = [mk('w', at(8), 40, true), mk('n', at(9), 100, false)]
    const w = buildWeeklyRecap(at(16), sessions, [recap('w', at(8), 10), recap('n', at(9), 90)], [])
    expect(w).toMatchObject({ playedMs: 2 * H, avgFps: 100, stutter: 90 })
  })
})
