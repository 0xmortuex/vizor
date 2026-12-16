/**
 * Game recap: a short card after each game closes (play time, FPS, 1% lows, ping, and whether the boost
 * helped). Its own file, recap.json, keeps the last recaps per game and the notification switch.
 *
 * Nothing here measures anything new. The FPS numbers are the session's frame summary (sessions.json), the
 * ping numbers come from the network quality monitor while it ran during the game, and the boost answer uses
 * the "What changed?" rules (src/shared/regression.ts): medians, an exact rank test, at least MIN_PER_SIDE
 * usable sessions on each side, otherwise "not enough data yet". Pure: no files, no clock, no Electron.
 */
import { z } from 'zod'
import type { Translate } from './i18n'
import { i18nFor } from './i18n'
import { CONFIDENCE_LEVELS, MAX_PER_SIDE, METRICS, MIN_PER_SIDE, MIN_SESSION_MS, OVERALL, enough, evaluateMetric, overallOf, usableSession, type MetricId } from './regression'
import { END_REASONS, type SessionRecord } from './sessions'
import { durationText } from './sessions-logic'
import { buildSlowdowns, recapSlowdownsSchema, slowdownsFailureSchema, type SlowdownInputs } from './recap-slowdowns' // lagwhy; recapsafe: slowdownsFailureSchema
import { recapObsSchema, type RecapObs } from './obs' // obs
import { recapBoundSchema } from './bound-recap' // bound
import type { WeeklyRecap } from './weekly-recap' // weekly

export const RECAP_FILE = 'recap.json'
export const RECAP_FILE_VERSION = 1
/** Recaps kept per game; the oldest are dropped. */
export const RECAP_MAX_PER_GAME = 20
/** Games with recaps; the game whose newest recap is oldest is dropped. */
export const RECAP_MAX_GAMES = 200
/** The measures the boost answer compares (the FPS ones of the "What changed?" list). */
export const RECAP_BOOST_METRICS = ['avgFps', 'low1Fps'] as const satisfies readonly MetricId[]

const isoSchema = z.iso.datetime()
const keySchema = z.string().min(1).max(64)
const msSchema = z.number().min(0).max(1_000_000)
const fpsSchema = z.number().min(0).max(100000)

/** The session's frame summary, as far as the recap shows it; null when no frames were captured. */
export const recapFpsSchema = z
  .object({
    frames: z.number().int().min(0),
    avgFps: fpsSchema.nullable(),
    low1Fps: fpsSchema.nullable(),
    low01Fps: fpsSchema.nullable(),
    spikes: z.number().int().min(0),
    maxFrametimeMs: msSchema.nullable()
  })
  .strict()
export type RecapFps = z.infer<typeof recapFpsSchema>

/** What the network quality monitor measured to one target while the game ran. */
export const recapPingSchema = z
  .object({
    target: z.string().min(1).max(120),
    host: z.string().min(1).max(260),
    method: z.enum(['tcp', 'icmp']),
    /** 'game' = one of this game's own servers (Network page); else the first target of the list. */
    source: z.enum(['default', 'custom', 'game']),
    /** Probes sent (lost ones included) and answered. */
    samples: z.number().int().min(0),
    received: z.number().int().min(0),
    lossPercent: z.number().min(0).max(100),
    avgMs: msSchema.nullable(),
    medianMs: msSchema.nullable(),
    p95Ms: msSchema.nullable(),
    minMs: msSchema.nullable(),
    maxMs: msSchema.nullable(),
    jitterMs: msSchema.nullable(),
    /** Answers at or above the spike threshold (the network page's "spiky" rule applied to the median). */
    spikes: z.number().int().min(0),
    spikeThresholdMs: msSchema.nullable(),
    verdict: z.enum(['unknown', 'good', 'fair', 'spiky', 'slow', 'losing']),
    // lagwhy: begin (optional, so older recaps still load)
    /** The longest stretch of answers at or above the spike threshold (at least two in a row), or null. */
    worst: z
      .object({ at: isoSchema, seconds: z.number().int().min(1).max(1_000_000), peakMs: msSchema, samples: z.number().int().min(2) })
      .strict()
      .nullable()
      .optional()
    // lagwhy: end
  })
  .strict()
export type RecapPing = z.infer<typeof recapPingSchema>

export const recapBoostMetricSchema = z
  .object({
    id: z.enum(RECAP_BOOST_METRICS),
    /** Usable sessions with a value, with boost and without. */
    onN: z.number().int().min(0),
    offN: z.number().int().min(0),
    onMedian: fpsSchema.nullable(),
    offMedian: fpsSchema.nullable(),
    /** with minus without; null when there was not enough to say. */
    delta: z.number().nullable(),
    p: z.number().min(0).max(1).nullable(),
    confidence: z.enum(CONFIDENCE_LEVELS),
    direction: z.enum(['worse', 'better', 'same', 'unknown'])
  })
  .strict()
export type RecapBoostMetric = z.infer<typeof recapBoostMetricSchema>

/** "Did the boost help?" for a session that had it on. */
export const recapBoostCheckSchema = z
  .object({
    overall: z.enum(OVERALL),
    /** Usable sessions of this game compared (the newest MAX_PER_SIDE of each side). */
    onSessions: z.number().int().min(0),
    offSessions: z.number().int().min(0),
    /** This session itself counts (long enough, frame data, no clock change). */
    thisUsable: z.boolean(),
    metrics: z.array(recapBoostMetricSchema).max(RECAP_BOOST_METRICS.length)
  })
  .strict()
export type RecapBoostCheck = z.infer<typeof recapBoostCheckSchema>

export const recapSchema = z
  .object({
    sessionId: keySchema,
    gameId: keySchema,
    gameName: z.string().min(1).max(120),
    startedAt: isoSchema,
    endedAt: isoSchema,
    durationMs: z.number().int().min(0),
    endReason: z.enum(END_REASONS),
    clockWarning: z.boolean(),
    boost: z.boolean(),
    fps: recapFpsSchema.nullable(),
    /** null: the monitor did not run while the game ran. */
    ping: recapPingSchema.nullable(),
    /** null: the boost was off in this session. */
    boostCheck: recapBoostCheckSchema.nullable(),
    /** "What slowed you down" (lagwhy; absent on recaps made before it existed). */
    slowdowns: recapSlowdownsSchema.optional(),
    /** recapsafe: why `slowdowns` is missing (what was recorded could not be read when the game ended). */
    slowdownsError: slowdownsFailureSchema.optional(),
    /** Hidden from the Dashboard (still listed per game). */
    dismissed: z.boolean(),
    /** obs: clips saved and OBS's skipped frames during the session; absent when OBS was not connected. */
    obs: recapObsSchema.optional(),
    /** bound: what limited the FPS (CPU, GPU, cap) and the stutter score; absent on older recaps and when nothing recorded it. */
    bound: recapBoundSchema.optional(), // bound
  })
  .strict()
export type Recap = z.infer<typeof recapSchema>

export const recapSettingsSchema = z.object({ notify: z.boolean() }).strict()
export type RecapSettings = z.infer<typeof recapSettingsSchema>

export const recapFileSchema = z
  .object({
    version: z.literal(RECAP_FILE_VERSION),
    settings: recapSettingsSchema,
    /** Game id -> its recaps, oldest first. */
    games: z.record(keySchema, z.array(recapSchema).min(1).max(RECAP_MAX_PER_GAME)),
    /** weekly: the week (its Monday, YYYY-MM-DD) last told about in a notification and last hidden with "Got it"; absent in older files. */
    weekly: z.object({ notified: z.iso.date().nullable(), seen: z.iso.date().nullable() }).strict().optional()
  })
  .strict()
  .refine((f) => Object.keys(f.games).length <= RECAP_MAX_GAMES, { message: `at most ${RECAP_MAX_GAMES} games` })
export type RecapFile = z.infer<typeof recapFileSchema>

export function createDefaultRecapFile(): RecapFile {
  return { version: RECAP_FILE_VERSION, settings: { notify: true }, games: {} }
}

/** What the Dashboard receives. */
export interface RecapSnapshot {
  settings: RecapSettings
  /** Game id -> recaps, newest first. */
  games: Record<string, Recap[]>
  /** The newest recap that was not dismissed, or null. */
  latest: Recap | null
  /** Why recap.json cannot be used (it could not be understood), or null. */
  loadError: string | null
  /** weekly: last week's recap (null when nothing was played), and whether "Got it" hid it from the Dashboard. */
  weekly: WeeklyRecap | null
  weeklySeen: boolean
}

// ---- building a recap -------------------------------------------------------------------------------

const EN: Translate = i18nFor('en').t

/**
 * Compare this game's recent usable sessions with boost on against those with boost off, with the
 * "What changed?" rules. Null when the boost was off in this session.
 */
export function boostCheck(rec: SessionRecord, history: readonly SessionRecord[]): RecapBoostCheck | null {
  if (!rec.applied.boost) return null
  const byId = new Map<string, SessionRecord>()
  for (const s of history) if (s.gameId === rec.gameId) byId.set(s.id, s)
  byId.set(rec.id, rec)
  const usable = [...byId.values()].filter(usableSession).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const on = usable.filter((s) => s.applied.boost).slice(0, MAX_PER_SIDE)
  const off = usable.filter((s) => !s.applied.boost).slice(0, MAX_PER_SIDE)
  const defs = METRICS.filter((d) => (RECAP_BOOST_METRICS as readonly MetricId[]).includes(d.id))
  // The lag measures are not compared, so whether lag was counted does not matter here.
  const tests = defs.filter((d) => enough(off, on, d, false)).length
  const results = defs.map((d) => evaluateMetric(d, off, on, false, tests, EN))
  const { overall } = overallOf(results, EN)
  return {
    overall,
    onSessions: on.length,
    offSessions: off.length,
    thisUsable: usableSession(rec),
    metrics: results.map((m) => ({
      id: m.id as (typeof RECAP_BOOST_METRICS)[number],
      onN: m.afterN,
      offN: m.beforeN,
      onMedian: m.afterMedian,
      offMedian: m.beforeMedian,
      delta: m.delta,
      p: m.p,
      confidence: m.confidence,
      direction: m.direction
    }))
  }
}

/**
 * The recap of a finished session. `ping` is what the monitor measured during it (null when it did not run).
 * `slow` (lagwhy) adds "What slowed you down"; without it the recap has no such section.
 */
export function buildRecap(rec: SessionRecord, history: readonly SessionRecord[], ping: RecapPing | null, slow?: SlowdownInputs, obs: RecapObs | null = null): Recap { // obs: obs
  const m = rec.summary
  return {
    sessionId: rec.id,
    gameId: rec.gameId,
    gameName: rec.gameName,
    startedAt: rec.startedAt,
    endedAt: rec.endedAt,
    durationMs: rec.durationMs,
    endReason: rec.endReason,
    clockWarning: rec.clockWarning,
    boost: rec.applied.boost,
    fps: m && m.frames > 0 ? { frames: m.frames, avgFps: m.avgFps, low1Fps: m.low1Fps, low01Fps: m.low01Fps, spikes: m.spikes, maxFrametimeMs: m.maxFrametimeMs } : null,
    ping,
    boostCheck: boostCheck(rec, history),
    ...(slow ? { slowdowns: buildSlowdowns(rec, ping, slow) } : {}), // lagwhy
    dismissed: false,
    ...(obs ? { obs } : {}) // obs
  }
}

// ---- the file ---------------------------------------------------------------------------------------

function newestAt(list: readonly Recap[]): string {
  return list.reduce((a, r) => (r.endedAt > a ? r.endedAt : a), '')
}

/** Add a recap (replacing one of the same session), keeping the per-game and game limits. */
export function addRecap(file: RecapFile, recap: Recap): RecapFile {
  const list = (file.games[recap.gameId] ?? []).filter((r) => r.sessionId !== recap.sessionId)
  const nextList = [...list, recap].sort((a, b) => a.endedAt.localeCompare(b.endedAt)).slice(-RECAP_MAX_PER_GAME)
  const all: Record<string, Recap[]> = { ...file.games, [recap.gameId]: nextList }
  const ids = Object.keys(all)
  if (ids.length <= RECAP_MAX_GAMES) return { ...file, games: all }
  const drop = new Set(
    ids
      .filter((id) => id !== recap.gameId)
      .sort((a, b) => newestAt(all[a] as Recap[]).localeCompare(newestAt(all[b] as Recap[])))
      .slice(0, ids.length - RECAP_MAX_GAMES)
  )
  return { ...file, games: Object.fromEntries(Object.entries(all).filter(([id]) => !drop.has(id))) }
}

/** Hide a recap from the Dashboard. Null when there is no such recap (the caller raises). */
export function dismissRecap(file: RecapFile, gameId: string, sessionId: string): RecapFile | null {
  const list = file.games[gameId]
  if (!list || !list.some((r) => r.sessionId === sessionId)) return null
  return { ...file, games: { ...file.games, [gameId]: list.map((r) => (r.sessionId === sessionId ? { ...r, dismissed: true } : r)) } }
}

export function recapSnapshot(file: RecapFile, loadError: string | null, weekly: WeeklyRecap | null): RecapSnapshot {
  const games: Record<string, Recap[]> = {}
  let latest: Recap | null = null
  for (const [id, list] of Object.entries(file.games)) {
    games[id] = [...list].reverse()
    for (const r of list) if (!r.dismissed && (latest === null || r.endedAt > latest.endedAt)) latest = r
  }
  return { settings: file.settings, games, latest, loadError, weekly, weeklySeen: weekly !== null && file.weekly?.seen === weekly.week }
}

// ---- words ------------------------------------------------------------------------------------------

/** The answer in plain words: one sentence for the verdict. */
export function boostAnswer(t: Translate, c: RecapBoostCheck): string {
  switch (c.overall) {
    case 'not-enough':
      return t('recap.boost.notEnough', { min: MIN_PER_SIDE, minutes: MIN_SESSION_MS / 60_000, on: c.onSessions, off: c.offSessions })
    case 'better':
      return t('recap.boost.better')
    case 'worse':
      return t('recap.boost.worse')
    case 'mixed':
      return t('recap.boost.mixed')
    case 'weak-signal':
      return t('recap.boost.weak')
    case 'no-clear-change':
      return t('recap.boost.same')
  }
}

/** The tone of the answer for a status chip. */
export function boostTone(c: RecapBoostCheck): 'ok' | 'warn' | 'info' {
  return c.overall === 'better' ? 'ok' : c.overall === 'worse' || c.overall === 'mixed' ? 'warn' : 'info'
}

/** The Windows notification. Numbers are whole; a part that was not measured says so. */
export function recapNotice(t: Translate, r: Recap, num: (n: number) => string): { title: string; body: string } {
  const parts: string[] = [t('recap.notice.played', { dur: durationText(t, r.durationMs) })]
  const f = r.fps
  if (f && f.avgFps !== null) {
    parts.push(f.low1Fps !== null ? t('recap.notice.fps', { fps: num(Math.round(f.avgFps)), low: num(Math.round(f.low1Fps)) }) : t('recap.notice.fpsNoLow', { fps: num(Math.round(f.avgFps)) }))
  } else {
    parts.push(t('recap.notice.noFps'))
  }
  if (r.ping && r.ping.avgMs !== null) parts.push(t('recap.notice.ping', { ms: num(Math.round(r.ping.avgMs)), count: r.ping.spikes }))
  return { title: t('recap.notice.title', { game: r.gameName }), body: parts.join(' ') }
}

/** weekly: the Windows notification that last week's recap is ready. */
export function weeklyNotice(t: Translate, w: WeeklyRecap): { title: string; body: string } {
  return { title: t('recap.week.notice.title'), body: t('recap.week.notice.body', { dur: durationText(t, w.playedMs) }) }
}
