/**
 * Temperatures over the months (the dust reminder). While a tracked game runs, main reads the GPU and CPU
 * temperature and load every TEMPTREND_SAMPLE_MS (src/main/temptrend/service.ts). Only readings taken while
 * that part worked hard (load >= TEMPTREND_LOAD_PCT) count, so the months compare like with like. Each
 * calendar month (local time) keeps, per part, how many readings fell on each whole °C; the month's value is
 * their median. temp-trend.json keeps TEMPTREND_KEEP_MONTHS months. Pure.
 */
import { z } from 'zod'
import type { DoctorCheck } from './doctor'
import type { Translate } from './i18n'

export const TEMPTREND_FILE = 'temp-trend.json'
export const TEMPTREND_FILE_VERSION = 1
export const TEMPTREND_SAMPLE_MS = 30_000
/** A reading counts for a part only at this load (percent) or more. */
export const TEMPTREND_LOAD_PCT = 80
/** Fewer counted readings than this (10 minutes of hard play): "not enough data" for that month. */
export const TEMPTREND_MIN_SAMPLES = 20
export const TEMPTREND_KEEP_MONTHS = 13
/** The Doctor warns at this rise (°C) against the month 3 months earlier. */
export const TEMPTREND_RISE_C = 8
const BASELINE_MONTHS_BACK = 3
/** Readings outside this range (°C) are sensor errors, not temperatures. */
const MIN_C = 1
const MAX_C = 125

export const TEMP_PARTS = ['gpu', 'cpu'] as const
export type TempPart = (typeof TEMP_PARTS)[number]

/** Whole °C -> how many counted readings had it. */
const histogramSchema = z.record(z.string().regex(/^\d{1,3}$/), z.number().int().min(1))
export const tempTrendFileSchema = z
  .object({
    version: z.literal(TEMPTREND_FILE_VERSION),
    months: z.array(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), gpu: histogramSchema, cpu: histogramSchema }).strict()).max(TEMPTREND_KEEP_MONTHS)
  })
  .strict()
export type TempTrendFile = z.infer<typeof tempTrendFileSchema>

export const TEMPTREND_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

export function createDefaultTempTrendFile(): TempTrendFile {
  return { version: TEMPTREND_FILE_VERSION, months: [] }
}

/** One sensor reading; null = not read. */
export interface TempSample {
  gpuLoad: number | null
  gpuTemp: number | null
  cpuLoad: number | null
  cpuTemp: number | null
}

/** "2026-09" in local time. */
export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthIndex(key: string): number {
  return Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1
}

/** The whole °C a reading counts as for this part, or null when it does not count (light load, not read, out of range). */
export function loadedTemp(load: number | null, temp: number | null): number | null {
  if (load === null || temp === null || load < TEMPTREND_LOAD_PCT) return null
  const c = Math.round(temp)
  return c >= MIN_C && c <= MAX_C ? c : null
}

/** The file with this reading counted; the same object when nothing counted (nothing to write). */
export function addSample(file: TempTrendFile, at: Date, s: TempSample): TempTrendFile {
  const gpu = loadedTemp(s.gpuLoad, s.gpuTemp)
  const cpu = loadedTemp(s.cpuLoad, s.cpuTemp)
  if (gpu === null && cpu === null) return file
  const key = monthKey(at)
  const old = file.months.find((m) => m.month === key) ?? { month: key, gpu: {}, cpu: {} }
  const bump = (h: Record<string, number>, c: number | null): Record<string, number> => (c === null ? h : { ...h, [c]: (h[c] ?? 0) + 1 })
  const months = [...file.months.filter((m) => m.month !== key), { month: key, gpu: bump(old.gpu, gpu), cpu: bump(old.cpu, cpu) }]
  months.sort((a, b) => monthIndex(a.month) - monthIndex(b.month))
  return { ...file, months: months.slice(-TEMPTREND_KEEP_MONTHS) }
}

/** A part in one month: the median °C, or null when fewer than TEMPTREND_MIN_SAMPLES readings counted. */
export interface PartMonth {
  c: number | null
  samples: number
}

export function partMonth(h: Readonly<Record<string, number>>): PartMonth {
  const bins = Object.entries(h)
    .map(([c, n]) => [Number(c), n] as const)
    .sort((a, b) => a[0] - b[0])
  const samples = bins.reduce((sum, [, n]) => sum + n, 0)
  if (samples < TEMPTREND_MIN_SAMPLES) return { c: null, samples }
  // the lower median for an even count: a whole °C, never between two bins
  let seen = 0
  for (const [c, n] of bins) {
    seen += n
    if (seen * 2 >= samples) return { c, samples }
  }
  throw new Error('temp-trend: median not found')
}

export interface TempMonth {
  month: string
  gpu: PartMonth
  cpu: PartMonth
}

export function tempMonths(file: TempTrendFile): TempMonth[] {
  return file.months.map((m) => ({ month: m.month, gpu: partMonth(m.gpu), cpu: partMonth(m.cpu) }))
}

/** The card shows once at least two months have a value for either part. */
export function showTempCard(months: readonly TempMonth[]): boolean {
  return months.filter((m) => m.gpu.c !== null || m.cpu.c !== null).length >= 2
}

export interface TempRise {
  part: TempPart
  month: string
  now: number
  thenMonth: string
  then: number
}

/**
 * The part's latest month with enough data against the month 3 months before it (or, when that one has too
 * little, the nearest earlier month that has enough). Null below TEMPTREND_RISE_C or with nothing to compare.
 */
export function tempRise(months: readonly TempMonth[], part: TempPart): TempRise | null {
  const full = months.filter((m) => m[part].c !== null)
  const latest = full[full.length - 1]
  if (!latest) return null
  const target = monthIndex(latest.month) - BASELINE_MONTHS_BACK
  const base = full.filter((m) => monthIndex(m.month) <= target).pop()
  if (!base) return null
  const now = latest[part].c as number
  const then = base[part].c as number
  return now - then >= TEMPTREND_RISE_C ? { part, month: latest.month, now, thenMonth: base.month, then } : null
}

/** The Doctor row: only when a part runs TEMPTREND_RISE_C or more hotter; the bigger rise is the title. */
export function tempTrendCheck(t: Translate, months: readonly TempMonth[], monthName: (month: string, withYear: boolean) => string): DoctorCheck | null {
  const rises = TEMP_PARTS.map((p) => tempRise(months, p))
    .filter((r): r is TempRise => r !== null)
    .sort((a, b) => b.now - b.then - (a.now - a.then))
  const top = rises[0]
  if (!top) return null
  const name = (r: TempRise): string => monthName(r.thenMonth, r.thenMonth.slice(0, 4) !== r.month.slice(0, 4))
  const also = rises[1]
  const detail = t('insights.temp.doc.detail', { now: top.now, then: top.then })
  return {
    id: 'temp-trend',
    group: 'system',
    title: t('insights.temp.doc.title', { part: t(`insights.temp.part.${top.part}`), rise: top.now - top.then, month: name(top) }),
    status: 'warn',
    detail: also ? `${detail} ${t('insights.temp.doc.also', { part: t(`insights.temp.part.${also.part}`), now: also.now, then: also.then, month: name(also) })}` : detail,
    todo: t('insights.temp.doc.todo')
  }
}
