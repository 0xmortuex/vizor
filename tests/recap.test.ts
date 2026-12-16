/**
 * Game recap: building a recap from a session (FPS from its summary, ping from the monitor's samples), the
 * boost answer (the "What changed?" rules: not enough data stays "not enough"), the recap.json limits,
 * dismissing, the notification text, the session-hook wrapper and the service with a real file.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import type { NetqTargetData } from '../src/shared/netq'
import {
  RECAP_MAX_GAMES,
  RECAP_MAX_PER_GAME,
  addRecap,
  boostAnswer,
  boostCheck,
  buildRecap,
  createDefaultRecapFile,
  dismissRecap,
  recapFileSchema,
  recapNotice,
  recapSnapshot,
  type Recap,
  type RecapBoostCheck
} from '../src/shared/recap'
import { emptyApplied, type SessionRecord, type SessionSummary } from '../src/shared/sessions'
import { MAX_RUN_SAMPLES, RecapPingTracker, spikeThreshold, summarizePing } from '../src/main/recap/ping-tracker'
import { sessionHooksWithRecap } from '../src/main/recap/hooks'
import { RecapService } from '../src/main/recap/service'
import type { SessionHooks } from '../src/main/controller'
import type { GameProfile } from '../src/shared/schemas'

const en = i18nFor('en')
const MIN = 60_000
const T0 = Date.parse('2026-11-01T18:00:00.000Z')

function summary(avgFps: number | null, low1Fps: number | null = avgFps === null ? null : avgFps * 0.7, frames = 50_000): SessionSummary {
  return { frames, avgFps, low1Fps, low01Fps: null, spikes: 3, maxFrametimeMs: 40, avgCpuLoad: null, avgGpuLoad: null }
}

let seq = 0
function sess(opts: { day: number; boost?: boolean; fps?: number | null; minutes?: number; gameId?: string; clock?: boolean; noSummary?: boolean }): SessionRecord {
  const start = T0 + opts.day * 24 * 3_600_000
  const dur = (opts.minutes ?? 30) * MIN
  return {
    id: `s-${seq++}`,
    gameId: opts.gameId ?? 'cs2',
    gameName: 'Counter-Strike 2',
    exe: 'cs2.exe',
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + dur).toISOString(),
    durationMs: dur,
    applied: { ...emptyApplied(), boost: opts.boost ?? false },
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: opts.clock ?? false,
    summary: opts.noSummary ? null : summary(opts.fps === undefined ? 100 : opts.fps)
  }
}

describe('building a recap', () => {
  it('takes FPS from the session summary and leaves the boost answer out when the boost was off', () => {
    const rec = sess({ day: 0, fps: 144 })
    const r = buildRecap(rec, [rec], null)
    expect(r.fps).toMatchObject({ avgFps: 144, frames: 50_000 })
    expect(r.ping).toBeNull()
    expect(r.boostCheck).toBeNull()
    expect(r.dismissed).toBe(false)
    expect(recapFileSchema.safeParse(addRecap(createDefaultRecapFile(), r)).success).toBe(true)
  })

  it('says "not measured" (null) for FPS when there was no frame data', () => {
    expect(buildRecap(sess({ day: 0, noSummary: true }), [], null).fps).toBeNull()
    const zero = { ...sess({ day: 0 }), summary: summary(null, null, 0) }
    expect(buildRecap(zero, [], null).fps).toBeNull()
  })
})

describe('did the boost help', () => {
  it('is "not enough data yet" with fewer than 3 usable sessions on a side, and says how many there are', () => {
    const history = [sess({ day: 0 }), sess({ day: 1 }), sess({ day: 2 }), sess({ day: 3, boost: true, fps: 140 })]
    const rec = sess({ day: 4, boost: true, fps: 150 })
    const c = boostCheck(rec, history)
    expect(c?.overall).toBe('not-enough')
    expect(c?.onSessions).toBe(2)
    expect(c?.offSessions).toBe(3)
    expect(boostAnswer(en.t, c as RecapBoostCheck)).toContain('Not enough data yet')
    expect(boostAnswer(en.t, c as RecapBoostCheck)).toContain('So far: 2 with, 3 without')
  })

  it('leaves out short sessions, sessions without frames and clock changes, and says this one was not counted', () => {
    const history = [sess({ day: 0, minutes: 2 }), sess({ day: 1, noSummary: true }), sess({ day: 2, clock: true })]
    const rec = sess({ day: 3, boost: true, minutes: 3 })
    const c = boostCheck(rec, history)
    expect(c).toMatchObject({ overall: 'not-enough', onSessions: 0, offSessions: 0, thisUsable: false })
  })

  it('finds "better" when sessions with the boost are clearly faster (enough of them on both sides)', () => {
    const off = Array.from({ length: 6 }, (_, i) => sess({ day: i, fps: 100 + i }))
    const on = Array.from({ length: 5 }, (_, i) => sess({ day: 10 + i, boost: true, fps: 130 + i }))
    const rec = sess({ day: 20, boost: true, fps: 136 })
    const c = boostCheck(rec, [...off, ...on])
    expect(c?.overall).toBe('better')
    expect(c?.onSessions).toBe(6)
    expect(c?.offSessions).toBe(6)
    const avg = c?.metrics.find((m) => m.id === 'avgFps')
    expect(avg?.direction).toBe('better')
    expect(avg?.offMedian).toBe(102.5)
    expect(avg?.onMedian).toBe(132.5)
  })

  it('finds no clear difference when the numbers overlap', () => {
    const fps = [100, 104, 98, 102, 101, 99]
    const off = fps.map((f, i) => sess({ day: i, fps: f }))
    const on = fps.map((f, i) => sess({ day: 10 + i, boost: true, fps: f + (i % 2 === 0 ? 1 : -1) }))
    const c = boostCheck(on[on.length - 1] as SessionRecord, [...off, ...on])
    expect(c?.overall).toBe('no-clear-change')
    expect(boostAnswer(en.t, c as RecapBoostCheck)).toContain('No clear difference')
  })

  it('only looks at this game and counts the finished session once', () => {
    const other = Array.from({ length: 6 }, (_, i) => sess({ day: i, gameId: 'valorant', fps: 300 }))
    const rec = sess({ day: 9, boost: true })
    const c = boostCheck(rec, [...other, rec])
    expect(c).toMatchObject({ onSessions: 1, offSessions: 0 })
  })
})

function recap(gameId: string, endedDay: number, sessionId = `${gameId}-${endedDay}`): Recap {
  const s = { ...sess({ day: endedDay, gameId }), id: sessionId }
  return buildRecap(s, [], null)
}

describe('recap.json', () => {
  it('keeps the newest recaps per game and replaces one of the same session', () => {
    let f = createDefaultRecapFile()
    for (let d = 0; d < RECAP_MAX_PER_GAME + 5; d++) f = addRecap(f, recap('cs2', d))
    expect(f.games['cs2']).toHaveLength(RECAP_MAX_PER_GAME)
    expect(f.games['cs2']?.[0]?.sessionId).toBe('cs2-5')
    f = addRecap(f, { ...recap('cs2', 24), durationMs: 1 })
    expect(f.games['cs2']).toHaveLength(RECAP_MAX_PER_GAME)
    expect(f.games['cs2']?.at(-1)?.durationMs).toBe(1)
    expect(recapFileSchema.safeParse(f).success).toBe(true)
  })

  it('drops the game whose newest recap is oldest past the game limit', () => {
    let f = createDefaultRecapFile()
    for (let g = 0; g <= RECAP_MAX_GAMES; g++) f = addRecap(f, recap(`g${g}`, g))
    expect(Object.keys(f.games)).toHaveLength(RECAP_MAX_GAMES)
    expect(f.games['g0']).toBeUndefined()
    expect(f.games[`g${RECAP_MAX_GAMES}`]).toBeDefined()
  })

  it('the Dashboard shows the newest recap that was not dismissed', () => {
    let f = addRecap(addRecap(createDefaultRecapFile(), recap('cs2', 1)), recap('valorant', 2))
    expect(recapSnapshot(f, null, null, null).latest?.gameId).toBe('valorant')
    f = dismissRecap(f, 'valorant', 'valorant-2') as typeof f
    expect(recapSnapshot(f, null, null, null).latest?.gameId).toBe('cs2')
    expect(recapSnapshot(f, null, null, null).games['valorant']?.[0]?.dismissed).toBe(true)
    expect(dismissRecap(f, 'valorant', 'nope')).toBeNull()
    expect(dismissRecap(f, 'nope', 'x')).toBeNull()
  })
})

describe('the notification text', () => {
  it('says the play time, FPS and ping, or that FPS was not measured', () => {
    const n = (v: number): string => en.fmt.number(v)
    const r: Recap = {
      ...recap('cs2', 0),
      durationMs: 65 * MIN,
      ping: summarizePing({ id: 'cloudflare', label: 'Cloudflare', host: '1.1.1.1', method: 'tcp', source: 'default' }, [20, 22, 21, 200])
    }
    expect(recapNotice(en.t, r, n)).toEqual({ title: 'Counter-Strike 2: session recap', body: 'Played 1 h 05 min. Average 100 FPS, 1% lows 70 FPS. Ping 66 ms, 1 spike.' })
    const none = { ...r, fps: null, ping: null }
    expect(recapNotice(en.t, none, n).body).toBe('Played 1 h 05 min. FPS was not measured.')
    const tr = i18nFor('tr')
    expect(recapNotice(tr.t, none, n).body).toBe('Oynama süresi: 1 sa 05 dk. FPS ölçülmedi.')
  })
})

function target(id: string, samples: { at: number; ms: number | null }[], source: NetqTargetData['source'] = 'default'): NetqTargetData {
  return {
    id,
    label: id,
    host: `${id}.example`,
    method: 'tcp',
    port: 443,
    source,
    gameName: null,
    samples,
    stats: { count: 0, received: 0, lossPercent: 0, last: null, min: null, avg: null, max: null, p95: null, jitter: null },
    verdict: { kind: 'unknown', text: '' },
    error: null
  }
}

describe('ping while the game ran', () => {
  it('takes only new samples after the start, counts losses and spikes, and forgets the run', () => {
    const p = new RecapPingTracker()
    p.start('cs2', 1000)
    p.observe([target('cloudflare', [{ at: 900, ms: 5 }, { at: 1000, ms: 20 }])])
    p.observe([target('cloudflare', [{ at: 900, ms: 5 }, { at: 1000, ms: 20 }, { at: 3000, ms: null }, { at: 5000, ms: 22 }, { at: 7000, ms: 90 }])])
    const r = p.take('cs2')
    expect(r).toMatchObject({ target: 'cloudflare', samples: 4, received: 3, lossPercent: 25, medianMs: 22, spikes: 1, spikeThresholdMs: 62 })
    expect(p.take('cs2')).toBeNull()
  })

  it('is null (not measured) when the monitor did not run during the game', () => {
    const p = new RecapPingTracker()
    p.start('cs2', 1000)
    expect(p.take('cs2')).toBeNull()
    p.start('cs2', 1000)
    p.observe([target('cloudflare', [])])
    expect(p.take('cs2')).toBeNull()
  })

  it("prefers the game's own server, also when it appears later, and starts over with it", () => {
    const p = new RecapPingTracker()
    p.start('cs2', 0)
    p.observe([target('cloudflare', [{ at: 10, ms: 30 }])])
    p.observe([target('cloudflare', [{ at: 10, ms: 30 }, { at: 20, ms: 30 }]), target('game-cs2-0', [{ at: 20, ms: 60 }], 'game'), target('game-valorant-0', [{ at: 20, ms: 9 }], 'game')])
    const r = p.take('cs2')
    expect(r).toMatchObject({ target: 'game-cs2-0', source: 'game', samples: 1, avgMs: 60 })
  })

  it('keeps at most MAX_RUN_SAMPLES per game', () => {
    const p = new RecapPingTracker()
    p.start('cs2', 0)
    const many = Array.from({ length: MAX_RUN_SAMPLES + 10 }, (_, i) => ({ at: i + 1, ms: 10 }))
    p.observe([target('cloudflare', many)])
    expect(p.take('cs2')?.samples).toBe(MAX_RUN_SAMPLES)
  })

  it('a spike is the Network page slow-tail rule applied to the median', () => {
    expect(spikeThreshold(20)).toBe(60)
    expect(spikeThreshold(100)).toBe(250)
  })
})

function game(id = 'cs2'): GameProfile {
  return { id, name: 'Counter-Strike 2', exe: 'cs2.exe' } as unknown as GameProfile
}

describe('the session hooks with the recap listening', () => {
  function setup(opts: { innerThrows?: boolean; recapThrows?: boolean } = {}) {
    const calls: string[] = []
    const reports: string[] = []
    const done = sess({ day: 0 })
    const active = [{ id: done.id, gameId: 'cs2' }]
    const inner: SessionHooks = {
      recoverOnStartup: () => calls.push('inner.recover'),
      gameStarted: () => calls.push('inner.start'),
      gameApplied: () => calls.push('inner.applied'),
      gameExited: () => {
        if (opts.innerThrows) throw new Error('sessions.json broken')
        calls.push('inner.exit')
        active.length = 0
      },
      shutdown: () => {
        calls.push('inner.shutdown')
        active.length = 0
      }
    }
    const hooks = sessionHooksWithRecap(
      inner,
      { activeSessions: () => [...active], finished: (id) => (id === done.id ? done : undefined) },
      {
        gameStarted: (id) => calls.push(`recap.start:${id}`),
        sessionFinished: (rec, notify) => {
          if (opts.recapThrows) throw new Error('disk full')
          calls.push(`recap.finished:${rec.id}:${notify}`)
          return buildRecap(rec, [], null)
        },
        forget: (id) => calls.push(`recap.forget:${id}`)
      },
      (m) => reports.push(m)
    )
    return { hooks, calls, reports, done }
  }

  it('calls the history first, then builds the recap with a notification', () => {
    const { hooks, calls, done } = setup()
    hooks.gameStarted(game(), emptyApplied())
    hooks.gameExited(game(), emptyApplied(), [])
    expect(calls).toEqual(['inner.start', 'recap.start:cs2', 'inner.exit', `recap.finished:${done.id}:true`])
  })

  it('a quit builds the recaps without a notification', () => {
    const { hooks, calls, done } = setup()
    hooks.shutdown([])
    expect(calls).toEqual(['inner.shutdown', `recap.finished:${done.id}:false`])
  })

  it('an error of the history propagates unchanged; the recap is not built', () => {
    const { hooks, calls } = setup({ innerThrows: true })
    expect(() => hooks.gameExited(game(), emptyApplied(), [])).toThrow('sessions.json broken')
    expect(calls).toEqual([])
  })

  it('a recap failure is reported with what failed, never swallowed', () => {
    const { hooks, reports } = setup({ recapThrows: true })
    hooks.gameExited(game(), emptyApplied(), [])
    expect(reports).toEqual(['Game recap: disk full'])
  })

  it('a game without a session record only drops its ping samples', () => {
    const { hooks, calls } = setup()
    hooks.gameExited(game('valorant'), emptyApplied(), [])
    expect(calls).toEqual(['inner.exit', 'recap.forget:valorant'])
  })
})

describe('the recap service with recap.json', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-recap-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  function open(history: SessionRecord[] = []) {
    const notes: string[] = []
    const emitted: unknown[] = []
    const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => 1000, history: () => history, emit: (s) => emitted.push(s), notify: (title, body) => notes.push(`${title} | ${body}`), log: () => {} })
    return { svc, notes, emitted }
  }

  it('keeps the recap in its file, shows the notification, and a second start reads it back', () => {
    const rec = sess({ day: 0, fps: 120 })
    const a = open([rec])
    a.svc.gameStarted('cs2')
    a.svc.observePing([target('cloudflare', [{ at: 2000, ms: 15 }])])
    a.svc.sessionFinished(rec, true)
    expect(a.notes).toHaveLength(1)
    expect(a.notes[0]).toContain('Average 120 FPS')
    expect(a.emitted).toHaveLength(1)
    const b = open()
    expect(b.svc.snapshot().latest).toMatchObject({ sessionId: rec.id, ping: { avgMs: 15 } })
  })

  it('no notification when the switch is off, or when the app quits', () => {
    const a = open()
    a.svc.setSettings({ notify: false })
    a.svc.sessionFinished(sess({ day: 0 }), true)
    a.svc.setSettings({ notify: true })
    a.svc.sessionFinished(sess({ day: 1 }), false)
    expect(a.notes).toEqual([])
    expect(Object.values(a.svc.snapshot().games).flat()).toHaveLength(2)
  })

  it('dismissing an unknown recap raises', () => {
    const a = open()
    expect(() => a.svc.dismiss('cs2', 'nope')).toThrow('There is no recap for that session.')
  })

  it('a damaged file is reported and not overwritten until reset', () => {
    const file = path.join(dir, 'recap.json')
    fs.writeFileSync(file, '{ not json')
    const a = open()
    expect(a.svc.snapshot().loadError).toContain('not valid JSON')
    expect(() => a.svc.sessionFinished(sess({ day: 0 }), true)).toThrow()
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json')
    a.svc.resetBroken()
    expect(a.svc.snapshot().loadError).toBeNull()
  })
})
