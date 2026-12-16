/**
 * Plan G: temperatures over the months (dust reminder): only high-load readings count, months follow local
 * time, a month needs enough readings, and the Doctor row needs an 8 °C rise against 3 months earlier.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import {
  addSample,
  createDefaultTempTrendFile,
  loadedTemp,
  monthKey,
  partMonth,
  showTempCard,
  TEMPTREND_KEEP_MONTHS,
  TEMPTREND_MIN_SAMPLES,
  tempMonths,
  tempRise,
  tempTrendCheck,
  type TempMonth,
  type TempTrendFile
} from '../src/shared/temptrend'
import { TempTrendService } from '../src/main/temptrend/service'

const t = i18nFor('en').t
const hot = { gpuLoad: 95, gpuTemp: 70, cpuLoad: 85, cpuTemp: 60 }

/** A month with `n` readings at `c` °C for a part, or not enough data when `c` is null. */
const month = (key: string, gpu: number | null, cpu: number | null = null): TempMonth => ({
  month: key,
  gpu: { c: gpu, samples: gpu === null ? 3 : TEMPTREND_MIN_SAMPLES },
  cpu: { c: cpu, samples: cpu === null ? 0 : TEMPTREND_MIN_SAMPLES }
})
const name = (m: string, withYear: boolean): string => (withYear ? `${m}*` : m)

describe('load filtering', () => {
  it('counts a part only at 80% load or more, with a temperature that was read and makes sense', () => {
    expect(loadedTemp(80, 66.6)).toBe(67)
    expect(loadedTemp(79.9, 66)).toBeNull()
    expect(loadedTemp(null, 66)).toBeNull()
    expect(loadedTemp(95, null)).toBeNull()
    expect(loadedTemp(95, 0)).toBeNull()
    expect(loadedTemp(95, 200)).toBeNull()
  })

  it('a reading with both parts idle changes nothing (the same object: nothing to write)', () => {
    const f = createDefaultTempTrendFile()
    expect(addSample(f, new Date(2026, 8, 5), { gpuLoad: 20, gpuTemp: 50, cpuLoad: 10, cpuTemp: 45 })).toBe(f)
  })

  it('each part is filtered on its own load', () => {
    const f = addSample(createDefaultTempTrendFile(), new Date(2026, 8, 5), { gpuLoad: 99, gpuTemp: 72, cpuLoad: 30, cpuTemp: 55 })
    expect(f.months).toEqual([{ month: '2026-09', gpu: { 72: 1 }, cpu: {} }])
  })
})

describe('monthly aggregation', () => {
  it('months follow local time: the last evening of a month and the first minute of the next are apart', () => {
    expect(monthKey(new Date(2026, 8, 30, 23, 59))).toBe('2026-09')
    expect(monthKey(new Date(2026, 9, 1, 0, 0))).toBe('2026-10')
    expect(monthKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-12')
    expect(monthKey(new Date(2027, 0, 1, 0, 1))).toBe('2027-01')
    let f = addSample(createDefaultTempTrendFile(), new Date(2026, 8, 30, 23, 59), hot)
    f = addSample(f, new Date(2026, 9, 1, 0, 0), hot)
    expect(f.months.map((m) => m.month)).toEqual(['2026-09', '2026-10'])
  })

  it('the month value is the median of the counted readings; a reading far off does not move it', () => {
    let f: TempTrendFile = createDefaultTempTrendFile()
    const temps = [...Array<number>(10).fill(70), ...Array<number>(9).fill(72), 99]
    for (const c of temps) f = addSample(f, new Date(2026, 8, 5), { ...hot, gpuTemp: c })
    expect(tempMonths(f)[0]?.gpu).toEqual({ c: 70, samples: 20 })
    expect(partMonth({ 60: 10, 64: 11 })).toEqual({ c: 64, samples: 21 })
  })

  it('a month with too few readings is "not enough data"', () => {
    expect(partMonth({ 70: TEMPTREND_MIN_SAMPLES - 1 })).toEqual({ c: null, samples: TEMPTREND_MIN_SAMPLES - 1 })
    expect(partMonth({})).toEqual({ c: null, samples: 0 })
  })

  it('keeps the last 13 months, oldest dropped first, sorted', () => {
    let f: TempTrendFile = createDefaultTempTrendFile()
    for (let i = 14; i >= 0; i--) f = addSample(f, new Date(2026, 11 - i, 10), hot)
    expect(f.months).toHaveLength(TEMPTREND_KEEP_MONTHS)
    expect(f.months[0]?.month).toBe('2025-12')
    expect(f.months.at(-1)?.month).toBe('2026-12')
  })

  it('the card shows from the second month with data', () => {
    expect(showTempCard([month('2026-09', 67)])).toBe(false)
    expect(showTempCard([month('2026-09', 67), month('2026-10', null)])).toBe(false)
    expect(showTempCard([month('2026-09', 67), month('2026-10', null, 60)])).toBe(true)
  })
})

describe('the 8 °C rule', () => {
  it('compares the latest full month with the one 3 months before', () => {
    const ms = [month('2026-09', 67), month('2026-10', 70), month('2026-11', 73), month('2026-12', 76)]
    expect(tempRise(ms, 'gpu')).toEqual({ part: 'gpu', month: '2026-12', now: 76, thenMonth: '2026-09', then: 67 })
    const row = tempTrendCheck(t, ms, name)
    expect(row).toMatchObject({ id: 'temp-trend', status: 'warn', title: 'Your GPU runs 9 °C hotter than in 2026-09', todo: 'Clean the dust filters and fans.' })
    expect(row?.detail).toBe('76 °C in games now, 67 °C then, at the same load.')
  })

  it('7 °C is not enough; no row', () => {
    const ms = [month('2026-09', 67), month('2026-12', 74)]
    expect(tempRise(ms, 'gpu')).toBeNull()
    expect(tempTrendCheck(t, ms, name)).toBeNull()
  })

  it('without data 3 months back it uses the nearest earlier month with data, never a newer one', () => {
    const ms = [month('2026-07', 66), month('2026-09', null), month('2026-10', 60), month('2026-12', 75)]
    expect(tempRise(ms, 'gpu')).toMatchObject({ thenMonth: '2026-07', then: 66 })
    expect(tempRise([month('2026-10', 60), month('2026-12', 75)], 'gpu')).toBeNull()
  })

  it('a newest month with too few readings is skipped; the latest full month counts', () => {
    const ms = [month('2026-08', 65), month('2026-11', 74), month('2026-12', null)]
    expect(tempRise(ms, 'gpu')).toMatchObject({ month: '2026-11', now: 74 })
  })

  it('across a new year: the month name carries the year, and both parts are told (bigger rise first)', () => {
    const ms = [month('2026-10', 65, 60), month('2027-01', 74, 70)]
    const row = tempTrendCheck(t, ms, name)
    expect(row?.title).toBe('Your CPU runs 10 °C hotter than in 2026-10*')
    expect(row?.detail).toBe('70 °C in games now, 60 °C then, at the same load. Your GPU too: 74 °C now, 65 °C in 2026-10*.')
  })

  it('Turkish text is there', () => {
    const row = tempTrendCheck(i18nFor('tr').t, [month('2026-09', 67), month('2026-12', 76)], () => 'Eylül')
    expect(row?.title).toBe('GPU’nuz Eylül ayına göre 9 °C daha sıcak çalışıyor')
  })
})

describe('the service', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  })

  it('a tick counts a reading into temp-trend.json; a failed read is reported once and nothing is written', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-temptrend-'))
    dirs.push(dir)
    const file = path.join(dir, 'temp-trend.json')
    const reports: string[] = []
    let fail = false
    const s = new TempTrendService({
      filePath: file,
      read: () => (fail ? Promise.reject(new Error('no sensors')) : Promise.resolve(hot)),
      now: () => new Date(2026, 11, 16, 20, 0),
      report: (m) => reports.push(m)
    })
    await s.tick()
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ version: 1, months: [{ month: '2026-12', gpu: { 70: 1 }, cpu: { 60: 1 } }] })
    fail = true
    await s.tick()
    await s.tick()
    expect(reports).toEqual(['Temperatures over the months: no sensors'])
    expect(s.months()[0]?.gpu.samples).toBe(1)
  })
})
