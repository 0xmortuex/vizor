/**
 * pinghours: ping by time of day. Times are built with the local Date constructor, so the tests mean the same
 * thing in every time zone (the buckets are local days and hours).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  PINGHOURS_FILE_VERSION,
  PINGHOURS_MIN_MINUTES,
  pingHoursFileSchema,
  addMinute,
  createDefaultPingHoursFile,
  minuteMedian,
  partOfDay,
  pingHoursSummary,
  prunePingHours,
  type PingHoursFile
} from '../src/shared/pinghours'
import { PingHoursService } from '../src/main/netq/ping-hours'
import type { NetqTargetData } from '../src/shared/netq'

const at = (day: number, hour: number, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime()
const NOW = at(30, 12)

/** `days` local days ending 30 Dec; each hour in `hours` gets PINGHOURS_MIN_MINUTES minutes of `ms(day, hour)`. */
function build(days: number, hours: readonly number[], ms: (day: number, hour: number) => number): PingHoursFile {
  let f = createDefaultPingHoursFile()
  for (let d = 30 - days + 1; d <= 30; d++) {
    for (const h of hours) for (let m = 0; m < PINGHOURS_MIN_MINUTES; m++) f = addMinute(f, at(d, h, m), ms(d, h), NOW)
  }
  return f
}

describe('aggregation', () => {
  it('takes the median of the answered samples of one minute, and needs 10 of them', () => {
    const start = at(16, 20)
    const samples = [...Array.from({ length: 10 }, (_, i) => ({ at: start + i * 2000, ms: 30 + i })), { at: start + 30_000, ms: null }, { at: start + 60_000, ms: 999 }]
    expect(minuteMedian(samples, start)).toBe(34.5)
    expect(minuteMedian(samples.slice(1), start)).toBeNull()
  })

  it('files a minute under its local day and hour', () => {
    const f = addMinute(addMinute(createDefaultPingHoursFile(), at(16, 23, 59), 40, NOW), at(17, 0, 0), 41, NOW)
    expect(f.days).toEqual({ '2026-12-16': { '23': [40] }, '2026-12-17': { '0': [41] } })
  })

  it('keeps the last 30 local days, today included', () => {
    const f: PingHoursFile = { version: 1, days: { '2026-11-30': { '1': [1] }, '2026-12-01': { '1': [2] }, '2026-12-30': { '1': [3] } } }
    expect(Object.keys(prunePingHours(f, NOW).days)).toEqual(['2026-12-01', '2026-12-30'])
  })
})

describe('the verdict', () => {
  const hours = [15, 16, 17, 18, 19, 20, 21, 22, 23]

  it('says nothing below 7 days with data', () => {
    const s = pingHoursSummary(build(6, hours, (_d, h) => (h >= 20 && h < 23 ? 80 : 40)))
    expect(s.days).toBe(6)
    expect(s.busy).toBeNull()
  })

  it('names the block of hours that is 20 ms or more over the usual on most days', () => {
    // 10 days; 20:00-23:00 is +38 ms on 7 of them (70 %), normal on the other 3
    const s = pingHoursSummary(build(10, hours, (d, h) => (h >= 20 && h < 23 && d % 10 < 7 ? 78 : 40)))
    expect(s.usualMs).toBe(40)
    expect(s.busy).toEqual({ from: 20, to: 23, riseMs: 38 })
    expect(partOfDay(20)).toBe('evening')
  })

  it('does not call a rise seen on fewer than 60 % of days a pattern', () => {
    const s = pingHoursSummary(build(10, hours, (d, h) => (h >= 20 && h < 23 && d % 10 < 5 ? 78 : 40)))
    expect(s.busy).toBeNull()
  })

  it('does not count a rise under 20 ms', () => {
    const s = pingHoursSummary(build(10, hours, (_d, h) => (h >= 20 && h < 23 ? 59 : 40)))
    expect(s.busy).toBeNull()
    expect(s.hours[20]).toBe(59)
    expect(s.hours[3]).toBeNull()
  })
})

describe('the service', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pinghours-'))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const target = (source: NetqTargetData['source'], ms: number, start: number): NetqTargetData =>
    ({ id: source, label: source, host: 'h', port: null, method: 'tcp', source, gameName: null, samples: Array.from({ length: 30 }, (_, i) => ({ at: start + i * 2000, ms })) }) as unknown as NetqTargetData

  it('keeps a closed minute of the general target only while a game runs', () => {
    const start = at(16, 20, 5)
    let now = start + 1000
    let game = false
    const svc = new PingHoursService({ filePath: path.join(dir, 'ping-hours.json'), targets: () => [target('game', 90, start), target('default', 42, start)], gameRunning: () => game, now: () => now, reportError: (m) => { throw new Error(m) } })
    svc.observe()
    now = start + 61_000
    svc.observe() // the minute closed with no game running: not kept
    game = true
    now = start + 122_000
    svc.observe() // next minute closed while a game runs (its samples are the first minute's only, so none fall inside: not kept)
    expect(fs.existsSync(path.join(dir, 'ping-hours.json'))).toBe(false)
    const svc2 = new PingHoursService({ filePath: path.join(dir, 'ping-hours.json'), targets: () => [target('game', 90, start), target('default', 42, start)], gameRunning: () => true, now: () => now, reportError: (m) => { throw new Error(m) } })
    now = start + 1000
    svc2.observe()
    now = start + 61_000
    svc2.observe()
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'ping-hours.json'), 'utf8')) as PingHoursFile
    expect(file.days).toEqual({ '2026-12-16': { '20': [42] } })
  })
})

describe('ping by hour: review fixes', () => {
  it('drops a day after today (the clock moved back) and keeps 120 minutes for a repeated hour', () => {
    const now = new Date(2026, 11, 16, 12).getTime()
    let f: PingHoursFile = { version: PINGHOURS_FILE_VERSION, days: { '2026-12-20': { '20': [30] } } }
    f = prunePingHours(f, now)
    expect(f.days['2026-12-20']).toBeUndefined()
    const start = new Date(2026, 11, 16, 2).getTime()
    for (let i = 0; i < 120; i++) f = addMinute(f, start + (i % 60) * 60_000, 30 + i, now)
    expect(f.days['2026-12-16']?.['2']).toHaveLength(120)
    expect(pingHoursFileSchema.safeParse(f).success).toBe(true)
  })
})
