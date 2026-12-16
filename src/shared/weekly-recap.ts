/**
 * Weekly recap: from Monday, last week's play time, average FPS and stutter score compared with the week
 * before, and how many tweaks Vizor put back after Windows undid them. Weeks are calendar weeks from
 * Monday 00:00 local time (the Sessions page's "this week"); a session that crosses a boundary counts
 * only the part inside the week. Warm-up sessions (the first launch after a shader clean or a driver change)
 * still count as play time, but are left out of the FPS and the stutter score. Pure: `now` is passed in.
 */
import type { Recap } from './recap'
import type { SessionRecord } from './sessions'
import { overlapMs, startOfMonth, startOfWeek } from './sessions-logic'

/** A stutter score change smaller than this (points of 100) is "about the same". */
export const WEEKLY_STUTTER_SAME = 5

export interface WeeklyRecap {
  /** Local date (YYYY-MM-DD) of the Monday that starts the recapped week; also its id. */
  week: string
  /** Local date of its Sunday. */
  weekEnd: string
  playedMs: number
  avgFps: number | null
  /** Change of the average FPS against the week before, in whole percent; null without FPS in either week. */
  fpsChange: number | null
  /** Stutter score (0 to 100, higher is smoother), weighted by the minutes each recap counted. */
  stutter: number | null
  stutterChange: 'better' | 'worse' | 'same' | null
  /** Tweaks Vizor re-applied after Windows undid them. */
  fixed: number
}

const DAY = 24 * 3_600_000

function dateKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Start of the week before the one `ms` lies in (local midnight; DST-safe). */
function weekBefore(ms: number): number {
  const d = new Date(startOfWeek(ms))
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7).getTime()
}

/** The id of the week a recap made now would be about. */
export function lastWeekKey(now: number): string {
  return dateKey(weekBefore(now))
}

interface WeekNumbers {
  playedMs: number
  avgFps: number | null
  stutter: number | null
}

function weekNumbers(from: number, to: number, sessions: readonly SessionRecord[], recaps: readonly Recap[]): WeekNumbers {
  let playedMs = 0
  let fpsSum = 0
  let fpsWeight = 0
  for (const s of sessions) {
    const ms = overlapMs(s, from, to)
    playedMs += ms
    const fps = s.warmup ? null : (s.summary?.avgFps ?? null) // warmup: not counted
    if (ms > 0 && fps !== null) {
      fpsSum += fps * ms
      fpsWeight += ms
    }
  }
  let stSum = 0
  let stWeight = 0
  const warm = new Set(sessions.filter((s) => s.warmup).map((s) => s.id)) // warmup: not counted
  for (const r of recaps) {
    const st = r.bound?.stutter
    if (!st || st.minutes <= 0 || warm.has(r.sessionId)) continue
    // a run across the Monday boundary counts in each week by the part of it played there, as play time does
    const a = Date.parse(r.startedAt)
    const b = Date.parse(r.endedAt)
    const share = b > a ? Math.max(0, Math.min(b, to) - Math.max(a, from)) / (b - a) : a >= from && a < to ? 1 : 0
    if (share > 0) {
      stSum += st.score * st.minutes * share
      stWeight += st.minutes * share
    }
  }
  return { playedMs, avgFps: fpsWeight > 0 ? fpsSum / fpsWeight : null, stutter: stWeight > 0 ? stSum / stWeight : null }
}

/** The numbers of a period [from, to) against the period [prevFrom, from); null when nothing was played in it. */
function periodRecap(from: number, to: number, prevFrom: number, sessions: readonly SessionRecord[], recaps: readonly Recap[], fixedAt: readonly string[]): Omit<WeeklyRecap, 'week' | 'weekEnd'> | null {
  const cur = weekNumbers(from, to, sessions, recaps)
  if (cur.playedMs === 0) return null
  const prev = weekNumbers(prevFrom, from, sessions, recaps)
  const fpsChange = cur.avgFps !== null && prev.avgFps !== null && prev.avgFps > 0 ? Math.round(((cur.avgFps - prev.avgFps) / prev.avgFps) * 100) : null
  const diff = cur.stutter !== null && prev.stutter !== null ? cur.stutter - prev.stutter : null
  return {
    playedMs: cur.playedMs,
    avgFps: cur.avgFps,
    fpsChange,
    stutter: cur.stutter === null ? null : Math.round(cur.stutter),
    stutterChange: diff === null ? null : Math.abs(diff) < WEEKLY_STUTTER_SAME ? 'same' : diff > 0 ? 'better' : 'worse',
    fixed: fixedAt.filter((iso) => {
      const at = Date.parse(iso)
      return at >= from && at < to
    }).length
  }
}

/** Last week's recap, or null when nothing was played last week. `fixedAt`: when Vizor re-applied a tweak (ISO). */
export function buildWeeklyRecap(now: number, sessions: readonly SessionRecord[], recaps: readonly Recap[], fixedAt: readonly string[]): WeeklyRecap | null {
  const to = startOfWeek(now)
  const from = weekBefore(now)
  const r = periodRecap(from, to, weekBefore(from), sessions, recaps, fixedAt)
  // weekEnd: the Sunday (half a day back is safe across a DST change)
  return r && { week: dateKey(from), weekEnd: dateKey(to - DAY / 2), ...r }
}

// month: begin
/** month: this calendar month so far (local time) against the whole month before. */
export interface MonthlyRecap extends Omit<WeeklyRecap, 'week' | 'weekEnd'> {
  /** Local date (YYYY-MM-DD) of the 1st of the month; also its id. */
  month: string
}

/** This month's recap so far, or null when nothing was played this month yet. */
export function buildMonthlyRecap(now: number, sessions: readonly SessionRecord[], recaps: readonly Recap[], fixedAt: readonly string[]): MonthlyRecap | null {
  const from = startOfMonth(now)
  const r = periodRecap(from, now, startOfMonth(from - 1), sessions, recaps, fixedAt)
  return r && { month: dateKey(from), ...r }
}
// month: end
