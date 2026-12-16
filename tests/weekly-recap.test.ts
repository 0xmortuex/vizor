/**
 * weekly: last week's recap (play time, FPS and stutter against the week before, tweaks Vizor fixed), its
 * once-a-week notification that waits while a game runs, and "Got it".
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildMonthlyRecap, buildWeeklyRecap, lastWeekKey } from '../src/shared/weekly-recap'
import { createDefaultRecapFile, recapFileSchema, type Recap } from '../src/shared/recap'
import { emptyApplied, type SessionRecord } from '../src/shared/sessions'
import { RecapService } from '../src/main/recap/service'

const H = 3_600_000
// Local times, so the test holds in any time zone. 2026-12-14 is a Monday.
const at = (d: number, h = 20): number => new Date(2026, 11, d, h).getTime()
const NOW = at(16, 10) // Wednesday; last week = Mon 7 .. Sun 13, the week before = Mon 30 Nov .. Sun 6

let seq = 0
function sess(start: number, hours: number, fps: number | null): SessionRecord {
  return {
    id: `s-${seq++}`,
    gameId: 'cs2',
    gameName: 'Counter-Strike 2',
    exe: 'cs2.exe',
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + hours * H).toISOString(),
    durationMs: hours * H,
    applied: emptyApplied(),
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: fps === null ? null : { frames: 1000, avgFps: fps, low1Fps: null, low01Fps: null, spikes: 0, maxFrametimeMs: null, avgCpuLoad: null, avgGpuLoad: null }
  }
}

/** A recap with only what the weekly recap reads. */
function recap(start: number, score: number, minutes: number, hours = minutes / 60): Recap {
  return { startedAt: new Date(start).toISOString(), endedAt: new Date(start + hours * H).toISOString(), bound: { stutter: { score, minutes } } } as unknown as Recap
}

describe('buildWeeklyRecap', () => {
  it('compares last week with the week before', () => {
    const sessions = [sess(at(8), 2, 110), sess(at(10), 1, 140), sess(at(2), 3, 100)]
    const recaps = [recap(at(8), 80, 120), recap(at(2), 60, 180)]
    const fixed = [new Date(at(9)).toISOString(), new Date(at(3)).toISOString(), new Date(at(15)).toISOString()]
    expect(buildWeeklyRecap(NOW, sessions, recaps, fixed)).toEqual({
      week: '2026-12-07',
      weekEnd: '2026-12-13',
      playedMs: 3 * H,
      avgFps: 120, // weighted by time: (110*2 + 140*1) / 3
      fpsChange: 20,
      stutter: 80,
      stutterChange: 'better',
      fixed: 1 // only the one inside last week
    })
  })

  it('counts only the part of a session inside the week (Monday 00:00 local)', () => {
    const r = buildWeeklyRecap(NOW, [sess(at(13, 23), 2, 100)], [], [])
    expect(r?.playedMs).toBe(1 * H)
    expect(lastWeekKey(at(14, 0))).toBe('2026-12-07')
    expect(lastWeekKey(at(13, 23))).toBe('2026-11-30')
  })

  it('splits the stutter of a run across Monday by the part played in each week', () => {
    // Sun 13 23:00 for 2 h: one hour in last week, one in this week; with a 1 h run at score 80 inside last week
    const r = buildWeeklyRecap(NOW, [sess(at(8), 1, 100)], [recap(at(13, 23), 40, 120), recap(at(8), 80, 60)], [])
    expect(r?.stutter).toBe(60) // (40*60 + 80*60) / 120, not (40*120 + 80*60) / 180
  })

  it('is null when nothing was played last week, even with games this week and the week before', () => {
    expect(buildWeeklyRecap(NOW, [sess(at(15), 2, 100), sess(at(2), 2, 100)], [], [])).toBeNull()
    expect(buildWeeklyRecap(NOW, [], [], [])).toBeNull()
  })

  it('has no comparison without a week before, and says "not measured" without FPS or stutter', () => {
    const r = buildWeeklyRecap(NOW, [sess(at(8), 2, null)], [], [])
    expect(r).toMatchObject({ playedMs: 2 * H, avgFps: null, fpsChange: null, stutter: null, stutterChange: null, fixed: 0 })
    const s = buildWeeklyRecap(NOW, [sess(at(8), 2, 100)], [recap(at(8), 70, 60), recap(at(1), 72, 60)], [])
    expect(s).toMatchObject({ fpsChange: null, stutter: 70, stutterChange: 'same' })
  })
})

describe('the weekly notification and "Got it"', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-weekly-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  function open(now: { v: number }, history: SessionRecord[]) {
    const notes: string[] = []
    const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => now.v, history: () => history, emit: () => {}, notify: (title, _body, about) => notes.push(`${about}: ${title}`), log: () => {} })
    return { svc, notes }
  }

  it('waits while a game runs, tells once a week, and a restart does not tell again', () => {
    const now = { v: NOW }
    const a = open(now, [sess(at(8), 2, 100)])
    a.svc.weeklyCheck(true)
    expect(a.notes).toEqual([])
    a.svc.weeklyCheck(false)
    a.svc.weeklyCheck(false)
    expect(a.notes).toEqual(['weekly: Your week in games is ready'])
    const b = open(now, [sess(at(8), 2, 100)])
    b.svc.weeklyCheck(false)
    expect(b.notes).toEqual([])
  })

  it('"Got it" hides it from the Dashboard until next Monday; the recap itself stays', () => {
    const now = { v: NOW }
    const history = [sess(at(8), 2, 100), sess(at(15), 2, 100)]
    const a = open(now, history)
    expect(a.svc.snapshot()).toMatchObject({ weekly: { week: '2026-12-07' }, weeklySeen: false })
    expect(a.svc.weeklySeen()).toMatchObject({ weekly: { week: '2026-12-07' }, weeklySeen: true })
    a.svc.weeklyCheck(false)
    expect(a.notes).toEqual([]) // hidden before the notification came: no notification
    now.v = at(21, 10) // next Monday: a new week to show
    expect(a.svc.snapshot()).toMatchObject({ weekly: { week: '2026-12-14' }, weeklySeen: false })
  })

  it('nothing to show: no notification, and "Got it" raises', () => {
    const a = open({ v: NOW }, [])
    a.svc.weeklyCheck(false)
    expect(a.notes).toEqual([])
    expect(() => a.svc.weeklySeen()).toThrow('nothing was played last week')
  })

  it('a recap.json from before the weekly recap still loads', () => {
    expect(recapFileSchema.safeParse(createDefaultRecapFile()).success).toBe(true)
  })
})

// month: this calendar month so far (local time) against the whole month before
describe('buildMonthlyRecap', () => {
  const nov = (d: number, h = 20): number => new Date(2026, 10, d, h).getTime()

  it('compares this month so far with the month before', () => {
    const sessions = [sess(at(3), 2, 120), sess(nov(10), 3, 100), sess(at(16, 12), 1, 300)] // the last one is after NOW
    const recaps = [recap(at(3), 80, 120), recap(nov(10), 60, 180)]
    const fixed = [new Date(at(5)).toISOString(), new Date(nov(20)).toISOString(), new Date(at(16, 12)).toISOString()]
    expect(buildMonthlyRecap(NOW, sessions, recaps, fixed)).toEqual({
      month: '2026-12-01',
      playedMs: 2 * H,
      avgFps: 120,
      fpsChange: 20,
      stutter: 80,
      stutterChange: 'better',
      fixed: 1 // only the one inside this month so far
    })
  })

  it('splits a session and its stutter across the 1st (00:00 local) by the part played in each month', () => {
    // Mon 30 Nov 23:00 for 2 h: one hour in November, one in December
    const across = sess(nov(30, 23), 2, 100)
    const r = buildMonthlyRecap(NOW, [across, sess(at(3), 1, 100)], [recap(nov(30, 23), 40, 120), recap(at(3), 80, 60)], [])
    expect(r?.playedMs).toBe(2 * H)
    expect(r?.stutter).toBe(60) // (40*60 + 80*60) / 120
    expect(buildMonthlyRecap(at(1, 0), [across], [], [])).toBeNull() // at midnight on the 1st nothing of December has passed yet
  })

  it('compares January with December across the year', () => {
    const jan = new Date(2027, 0, 10).getTime()
    const r = buildMonthlyRecap(jan, [sess(new Date(2027, 0, 4, 20).getTime(), 1, 110), sess(at(20), 1, 100), sess(nov(20), 1, 50)], [], [])
    expect(r).toMatchObject({ month: '2027-01-01', playedMs: 1 * H, fpsChange: 10 }) // November is not the month before
  })

  it('is null when nothing was played this month yet, even with games last month', () => {
    expect(buildMonthlyRecap(NOW, [sess(nov(10), 2, 100)], [], [])).toBeNull()
    expect(buildMonthlyRecap(NOW, [], [], [])).toBeNull()
  })

  it('is in the snapshot next to the weekly recap', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-monthly-'))
    try {
      const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => NOW, history: () => [sess(at(3), 2, 100)], emit: () => {}, notify: () => {}, log: () => {} })
      expect(svc.snapshot()).toMatchObject({ weekly: null, monthly: { month: '2026-12-01', playedMs: 2 * H } })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
