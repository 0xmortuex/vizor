/**
 * pinghours: ping by time of day (the card at the top of the Network page).
 *
 * The quality monitor's samples, only for minutes when a game was running, are kept as one median per minute,
 * grouped by local day and hour (ping-hours.json, its own version), for the last 30 days. From them: the usual
 * ping per hour, and a verdict when a block of consecutive hours is clearly higher on most days. Pure: no
 * system access, so the renderer can use the types.
 */
import { z } from 'zod'
import { median } from './regression'

export const PINGHOURS_FILE = 'ping-hours.json'
export const PINGHOURS_FILE_VERSION = 1
/** Days kept, today included. */
export const PINGHOURS_KEEP_DAYS = 30
/** The card shows the hours only from this many days with data. */
export const PINGHOURS_MIN_DAYS = 7
/** An hour of one day is "high" when its median is at least this much over the usual ping. */
export const PINGHOURS_RISE_MS = 20
/** An hour is busy when it was high on at least this share of the days it has data for… */
export const PINGHOURS_SHARE = 0.6
/** …and it has data on at least this many days (one bad evening is not a pattern). */
export const PINGHOURS_MIN_HOUR_DAYS = 3
/** An hour of one day counts when it holds at least this many measured minutes. */
export const PINGHOURS_MIN_MINUTES = 5
/** A minute counts when at least this many of its samples were answered. */
export const PINGHOURS_MIN_SAMPLES = 10

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const hourKey = z.string().regex(/^(?:[0-9]|1[0-9]|2[0-3])$/)

export const pingHoursFileSchema = z
  .object({
    version: z.literal(PINGHOURS_FILE_VERSION),
    /** Local day -> local hour (0-23) -> the median ping (ms) of each measured minute in it. */
    days: z.record(dayKey, z.record(hourKey, z.array(z.number().nonnegative().max(60_000)).max(120))) // 120: the hour clocks repeat when summer time ends
  })
  .strict()
export type PingHoursFile = z.infer<typeof pingHoursFileSchema>

export const PINGHOURS_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

export function createDefaultPingHoursFile(): PingHoursFile {
  return { version: PINGHOURS_FILE_VERSION, days: {} }
}

const pad = (n: number): string => String(n).padStart(2, '0')
const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** The median of the answered samples in [startMs, startMs + 1 min), rounded to 0.1 ms; null when too few answered. */
export function minuteMedian(samples: readonly { at: number; ms: number | null }[], startMs: number): number | null {
  const ok = samples.filter((s) => s.at >= startMs && s.at < startMs + 60_000 && s.ms !== null).map((s) => s.ms as number)
  if (ok.length < PINGHOURS_MIN_SAMPLES) return null
  return Math.round((median(ok) as number) * 10) / 10
}

/** Keep only the last PINGHOURS_KEEP_DAYS local days (today included); a day after today (the clock or time zone moved back) is dropped too. */
export function prunePingHours(file: PingHoursFile, nowMs: number): PingHoursFile {
  const now = new Date(nowMs)
  const oldest = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (PINGHOURS_KEEP_DAYS - 1)))
  const today = localDay(now)
  return { ...file, days: Object.fromEntries(Object.entries(file.days).filter(([day]) => day >= oldest && day <= today)) }
}

/** Add one measured minute (its start time, local day and hour) and prune. */
export function addMinute(file: PingHoursFile, startMs: number, medianMs: number, nowMs: number): PingHoursFile {
  const at = new Date(startMs)
  const day = localDay(at)
  const hour = String(at.getHours())
  const hours = { ...(file.days[day] ?? {}) }
  hours[hour] = [...(hours[hour] ?? []), medianMs].slice(-120) // a repeated local hour (summer time ends) holds two real hours
  return prunePingHours({ ...file, days: { ...file.days, [day]: hours } }, nowMs)
}

export interface PingHoursBusy {
  /** First busy hour (0-23). */
  from: number
  /** The hour the block ends (exclusive, 1-24): "20:00–23:00" is from 20, to 23. */
  to: number
  /** How far the block is over the usual ping, ms (rounded). */
  riseMs: number
}

export interface PingHoursSummary {
  /** Days with any measured minute. */
  days: number
  /** The usual ping per hour (median over the days), ms; null for an hour with no data. */
  hours: (number | null)[]
  /** The person's usual ping: the median of the hours above. */
  usualMs: number | null
  /** The busy block; null below PINGHOURS_MIN_DAYS days or when no block stands out. */
  busy: PingHoursBusy | null
}

/** The per-hour picture and the verdict. */
export function pingHoursSummary(file: PingHoursFile): PingHoursSummary {
  const dayMeds = Object.values(file.days).map((hours) => {
    const row: (number | null)[] = Array.from({ length: 24 }, () => null)
    for (const [h, minutes] of Object.entries(hours)) if (minutes.length >= PINGHOURS_MIN_MINUTES) row[Number(h)] = median(minutes)
    return row
  })
  const days = Object.values(file.days).filter((hours) => Object.values(hours).some((m) => m.length > 0)).length
  const column = (h: number): number[] => dayMeds.map((r) => r[h]).filter((v): v is number => v !== null && v !== undefined)
  const hours = Array.from({ length: 24 }, (_, h) => median(column(h)))
  const usualMs = median(hours.filter((v): v is number => v !== null))
  if (days < PINGHOURS_MIN_DAYS || usualMs === null) return { days, hours, usualMs, busy: null }
  const busyHour = hours.map((_, h) => {
    const c = column(h)
    return c.length >= PINGHOURS_MIN_HOUR_DAYS && c.filter((v) => v - usualMs >= PINGHOURS_RISE_MS).length / c.length >= PINGHOURS_SHARE
  })
  // shortcut: a block does not wrap past midnight (22:00–01:00 reads as two blocks; the longer one is named).
  let best: { from: number; to: number } | null = null
  for (let h = 0; h < 24; h++) {
    if (!busyHour[h] || (h > 0 && busyHour[h - 1])) continue
    let to = h
    while (to < 24 && busyHour[to]) to++
    if (best === null || to - h > best.to - best.from) best = { from: h, to }
  }
  if (best === null) return { days, hours, usualMs, busy: null }
  const rises = hours.slice(best.from, best.to).map((v) => (v ?? usualMs) - usualMs)
  return { days, hours, usualMs, busy: { ...best, riseMs: Math.round(median(rises) as number) } }
}

/** Morning, afternoon, evening or night, from the hour a block starts. */
export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' | 'night' {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 22) return 'evening'
  return 'night'
}

export interface PingHoursSnapshot extends PingHoursSummary {
  minDays: number
  /** Why ping-hours.json is not being kept (it could not be read), or null. */
  loadError: string | null
}
