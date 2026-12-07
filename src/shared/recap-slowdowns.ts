/**
 * "What slowed you down": up to three moments of a finished game, in plain words, for the game recap.
 *
 * Nothing here detects anything. Every moment is something an existing feature already recorded:
 *  - the lag detective's incidents (sessions.json `incidents`): FPS drops, freezes and ping spikes, with
 *    the cause it ranked first; who it was is read with the culprit leaderboard's own `attribute()`;
 *  - the throttle view's worst stretch (session summary `throttle.worst`);
 *  - the ping monitor's longest stretch over the spike line (recap ping `worst`), used only when the lag
 *    detective recorded no ping incident in that session;
 *  - a busy browser tab Vex measured around an incident (Black Box `perf.tabcost`, via `tabCulpritFor`),
 *    only when the incident itself named no program.
 *
 * Honesty: a moment with no recorded cause says "cause not recorded" plus what to turn on so it is
 * recorded next time. A "probable" cause is worded as something that happened at the same time, never
 * as the cause. Moments are stored as numbers and codes (recap.json), so the card speaks the reader's
 * language. Pure: no files, no clock, no Electron.
 */
import { z } from 'zod'
import type { I18n, Translate } from './i18n'
import { attribute } from './culprits'
import { safeProcessName } from './lag-export'
import { displayName } from './lag-engine'
import { LAG_CAUSES, type LagIncident, type LagTabCause } from './lag'
import type { RecapPing } from './recap'
import type { SessionRecord } from './sessions'
import { THROTTLE_MISSING, missingText, type ThrottleSummary } from './throttle'

/** Most moments a recap shows. */
export const MAX_MOMENTS = 3
/** A throttle stretch shorter than this is not a moment. */
export const MIN_THROTTLE_SEC = 5
/** A frame that took this much longer than normal counts as a full-strength freeze. */
export const HITCH_FULL_MS = 200
/** A ping this much over normal counts as a full-strength spike. */
export const PING_FULL_MS = 150
/** Clock share lost while throttled counts this much at most when the clocks were not read. */
export const THROTTLE_UNREAD_SEVERITY = 0.2

export const MOMENT_KINDS = ['fps-drop', 'hitch', 'ping', 'throttle'] as const
export type MomentKind = (typeof MOMENT_KINDS)[number]

/** What to turn on (or what is known) when no cause was recorded. */
export const SLOWDOWN_HINTS = ['frames', 'lag-off', 'lag-missed', 'blackbox-off', 'nothing-moved', 'ping-off'] as const
export type SlowdownHint = (typeof SLOWDOWN_HINTS)[number]

const LIMITING_THROTTLE = ['thermal', 'power-limit', 'power-mode', 'unknown'] as const

const pct = z.number().min(0).max(100)
const sure = z.enum(['dominant', 'probable'])
const conf = z.number().min(0).max(1).nullable()

export const slowdownCauseSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('program'), name: z.string().min(1).max(80), what: z.enum(['cpu', 'disk']), pct, sure, confidence: conf }).strict(),
  z.object({ type: z.literal('tab'), host: z.string().min(1).max(200), pct: z.number().min(0).max(10_000), confidence: conf }).strict(),
  z.object({ type: z.literal('kind'), kind: z.enum(LAG_CAUSES), sure, confidence: conf }).strict(),
  z
    .object({
      type: z.literal('throttle'),
      kind: z.enum(LIMITING_THROTTLE),
      scope: z.enum(['gpu', 'cpu']).nullable(),
      tempC: z.number().min(0).max(200).nullable(),
      /** Lowest GPU clock as a percent of its maximum while it was held back. */
      clockPct: z.number().min(0).max(200).nullable(),
      missing: z.array(z.enum(THROTTLE_MISSING)).max(THROTTLE_MISSING.length)
    })
    .strict(),
  z.object({ type: z.literal('none'), hints: z.array(z.enum(SLOWDOWN_HINTS)).max(SLOWDOWN_HINTS.length) }).strict()
])
export type SlowdownCause = z.infer<typeof slowdownCauseSchema>

export const slowdownMomentSchema = z
  .object({
    kind: z.enum(MOMENT_KINDS),
    /** When it started (the PC clock), or null when the recording had no wall time for it. */
    at: z.iso.datetime().nullable(),
    seconds: z.number().int().min(1).max(1_000_000),
    /** fps-drop: FPS at its worst; hitch: the longest frame in ms; ping: ms at its worst; throttle: null. */
    value: z.number().min(0).max(10_000_000).nullable(),
    /** The normal reading just before it (same unit), or null. */
    normal: z.number().min(0).max(10_000_000).nullable(),
    /** Seconds of play the moment cost, weighted by how bad it was (only used to rank). */
    impact: z.number().min(0).max(1_000_000),
    source: z.enum(['lag', 'ping-monitor', 'throttle']),
    /** The lag incident in sessions.json, for the Details link. */
    incidentId: z.string().min(1).max(64).nullable(),
    cause: slowdownCauseSchema,
    /** The readings behind it as the recording worded them (Debug). */
    evidence: z.array(z.string().max(300)).max(4)
  })
  .strict()
export type SlowdownMoment = z.infer<typeof slowdownMomentSchema>

export const recapSlowdownsSchema = z
  .object({
    v: z.literal(1),
    status: z.enum(['some', 'smooth', 'no-data']),
    /** The ranked moments, worst first. */
    moments: z.array(slowdownMomentSchema).max(MAX_MOMENTS),
    /** How many moments there were before the list was cut to MAX_MOMENTS. */
    total: z.number().int().min(0).max(100_000),
    /** What was recording during this game. null = not known. */
    recorded: z
      .object({
        frames: z.boolean(),
        lagDetective: z.boolean().nullable(),
        ping: z.boolean(),
        blackBox: z.boolean().nullable(),
        throttle: z.boolean()
      })
      .strict(),
    /** For 'no-data' (and as a footnote otherwise): what to turn on. */
    hints: z.array(z.enum(SLOWDOWN_HINTS)).max(SLOWDOWN_HINTS.length)
  })
  .strict()
export type RecapSlowdowns = z.infer<typeof recapSlowdownsSchema>

// recapsafe: begin
/** Why a recap has no "What slowed you down": what was recorded could not be read when the game ended. */
export const SLOWDOWN_FAILURES = ['read-failed'] as const
export type SlowdownFailureCode = (typeof SLOWDOWN_FAILURES)[number]
/** Longest kept reason (the error's own text). */
export const SLOWDOWN_FAILURE_REASON_MAX = 500
export const slowdownsFailureSchema = z
  .object({
    code: z.enum(SLOWDOWN_FAILURES),
    /** The error's own message, as it was raised. */
    reason: z.string().max(SLOWDOWN_FAILURE_REASON_MAX)
  })
  .strict()
export type SlowdownsFailure = z.infer<typeof slowdownsFailureSchema>

/** A failure from whatever was thrown, with the reason cut to fit recap.json. */
export function slowdownsFailure(code: SlowdownFailureCode, err: unknown): SlowdownsFailure {
  const reason = err instanceof Error ? err.message : String(err)
  return { code, reason: reason.slice(0, SLOWDOWN_FAILURE_REASON_MAX) }
}
// recapsafe: end

/** What the main process knows at the end of the game besides the session record. */
export interface SlowdownInputs {
  /** The lag detective's switch while the game ran (null when unknown). */
  lagDetective: boolean | null
  /** The Black Box switch (null when unknown). */
  blackBox: boolean | null
  /** A busy browser tab around an incident (Black Box perf.tabcost), or null. Only asked for the shown moments. */
  tabCause?: (incident: LagIncident) => LagTabCause | null
}

// ---- ranking ------------------------------------------------------------------------------------

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))
const round2 = (v: number): number => Math.round(v * 100) / 100

/** How bad an incident was, 0..1, from its own numbers. */
export function incidentSeverity(inc: Pick<LagIncident, 'kind' | 'value' | 'normal'>): number {
  switch (inc.kind) {
    case 'fps-drop':
      return inc.normal !== null && inc.normal > 0 ? clamp01(1 - inc.value / inc.normal) : 0.5
    case 'frametime':
      return clamp01((inc.value - (inc.normal ?? 0)) / HITCH_FULL_MS)
    case 'ping':
      return clamp01((inc.value - (inc.normal ?? 0)) / PING_FULL_MS)
  }
}

/** Impact = seconds x severity (a single freeze counts as one second). */
export function impactOf(seconds: number, severity: number): number {
  return round2(Math.max(1, seconds) * clamp01(severity))
}

// ---- moments from what was recorded ---------------------------------------------------------------

function clipLines(lines: readonly string[]): string[] {
  return lines.slice(0, 4).map((l) => l.slice(0, 300))
}

function incidentCause(inc: LagIncident, lagOn: boolean | null, blackBox: boolean | null): SlowdownCause {
  const who = attribute(inc)
  const top = [...inc.causes].sort((a, b) => b.score - a.score)[0]
  const sureOf = inc.verdict === 'dominant' ? 'dominant' : 'probable'
  if (who !== null && top) {
    const confidence = top.confidence ?? null
    if (who !== 'own' && who.name !== null) {
      const what = top.kind === 'disk' ? 'disk' : 'cpu'
      const s = inc.suspects.find((x) => x.what === what)
      return { type: 'program', name: safeProcessName(who.name).slice(0, 80), what, pct: Math.min(100, Math.max(0, Math.round(s?.share ?? 0))), sure: sureOf, confidence }
    }
    return { type: 'kind', kind: top.kind, sure: sureOf, confidence }
  }
  // Nothing ranked: the detective read the PC and nothing moved.
  const hints: SlowdownHint[] = []
  if (lagOn !== false) hints.push('nothing-moved')
  if (blackBox === false) hints.push('blackbox-off')
  return { type: 'none', hints }
}

function incidentMoment(inc: LagIncident, inputs: SlowdownInputs): SlowdownMoment {
  const kind: MomentKind = inc.kind === 'fps-drop' ? 'fps-drop' : inc.kind === 'ping' ? 'ping' : 'hitch'
  const top = [...inc.causes].sort((a, b) => b.score - a.score)[0]
  return {
    kind,
    at: inc.at,
    seconds: Math.max(1, Math.round(inc.seconds)),
    value: inc.value,
    normal: inc.normal,
    impact: impactOf(inc.seconds, incidentSeverity(inc)),
    source: 'lag',
    incidentId: inc.id,
    cause: incidentCause(inc, inputs.lagDetective, inputs.blackBox),
    evidence: clipLines([inc.headline, ...(top?.evidence ?? [])])
  }
}

function throttleMoment(th: ThrottleSummary): SlowdownMoment | null {
  const w = th.worst
  if (th.dominant === null || w === null || w.durSec < MIN_THROTTLE_SEC) return null
  const kind = (LIMITING_THROTTLE as readonly string[]).includes(w.kind) ? (w.kind as (typeof LIMITING_THROTTLE)[number]) : null
  if (kind === null) return null
  const ratio = th.evidence.clockRatioMin
  const severity = ratio !== null ? clamp01(1 - ratio) : THROTTLE_UNREAD_SEVERITY
  const gpuTemp = w.scope === 'gpu' || w.scope === null ? th.evidence.gpuTempMax : null
  return {
    kind: 'throttle',
    at: w.startedAt ?? null,
    seconds: Math.max(1, w.durSec),
    value: null,
    normal: null,
    impact: impactOf(w.durSec, Math.max(severity, 0.05)),
    source: 'throttle',
    incidentId: null,
    cause: {
      type: 'throttle',
      kind,
      scope: w.scope,
      tempC: gpuTemp,
      clockPct: ratio === null ? null : Math.round(ratio * 100),
      missing: [...th.missing]
    },
    evidence: clipLines([w.text])
  }
}

function pingMoment(p: RecapPing, lagOn: boolean | null): SlowdownMoment | null {
  const w = p.worst
  if (!w) return null
  const normal = p.medianMs
  return {
    kind: 'ping',
    at: w.at,
    seconds: Math.max(1, w.seconds),
    value: w.peakMs,
    normal,
    impact: impactOf(w.seconds, clamp01((w.peakMs - (normal ?? 0)) / PING_FULL_MS)),
    source: 'ping-monitor',
    incidentId: null,
    // The monitor only measures the ping; nothing read what else was happening.
    cause: { type: 'none', hints: [lagOn === false ? 'lag-off' : 'lag-missed'] },
    evidence: []
  }
}

/** The moments of a finished session, worst first, and what was recording. */
export function buildSlowdowns(rec: SessionRecord, ping: RecapPing | null, inputs: SlowdownInputs): RecapSlowdowns {
  const frames = rec.summary !== null && rec.summary.frames > 0
  const throttle = rec.summary?.throttle ?? null
  const incidents = rec.incidents ?? []
  const all: SlowdownMoment[] = incidents.map((inc) => incidentMoment(inc, inputs))
  const th = throttle ? throttleMoment(throttle) : null
  if (th) all.push(th)
  if (ping && !incidents.some((i) => i.kind === 'ping')) {
    const pm = pingMoment(ping, inputs.lagDetective)
    if (pm) all.push(pm)
  }
  all.sort((a, b) => b.impact - a.impact || (a.at ?? '').localeCompare(b.at ?? ''))
  const moments = all.slice(0, MAX_MOMENTS).map((m) => withTab(m, incidents, inputs))

  const hints: SlowdownHint[] = []
  if (!frames) hints.push('frames')
  if (inputs.lagDetective === false) hints.push('lag-off')
  if (ping === null) hints.push('ping-off')
  if (inputs.blackBox === false) hints.push('blackbox-off')

  const status: RecapSlowdowns['status'] = moments.length > 0 ? 'some' : frames && inputs.lagDetective === true ? 'smooth' : 'no-data'
  return {
    v: 1,
    status,
    moments,
    total: all.length,
    recorded: { frames, lagDetective: inputs.lagDetective, ping: ping !== null, blackBox: inputs.blackBox, throttle: throttle !== null },
    hints
  }
}

/** A shown lag moment that named no program can still have a busy browser tab Vex measured at that time. */
function withTab(m: SlowdownMoment, incidents: readonly LagIncident[], inputs: SlowdownInputs): SlowdownMoment {
  if (m.source !== 'lag' || !inputs.tabCause || inputs.blackBox === false) return m
  if (m.cause.type === 'program' || m.cause.type === 'throttle') return m
  if (m.cause.type === 'kind' && m.cause.kind !== 'cpu-bound' && m.cause.kind !== 'cpu-process') return m
  const inc = incidents.find((i) => i.id === m.incidentId)
  if (!inc) return m
  const tab = inputs.tabCause(inc)
  if (!tab) return m
  return {
    ...m,
    cause: { type: 'tab', host: tab.host.slice(0, 200), pct: Math.max(0, Math.round(tab.cpuPct)), confidence: tab.confidence },
    evidence: clipLines([...m.evidence, ...tab.evidence])
  }
}

// ---- words --------------------------------------------------------------------------------------

type Words = Pick<I18n, 't' | 'fmt'>

/** "8 s" / "3 min" / "1 h 5 min": short, for inside a sentence. */
export function shortDuration(t: Translate, seconds: number): string {
  const s = Math.max(1, Math.round(seconds))
  if (s < 90) return t('recap.slow.sec', { n: s })
  const min = Math.round(s / 60)
  if (min < 60) return t('recap.slow.min', { n: min })
  return t('recap.slow.hourMin', { h: Math.floor(min / 60), m: min % 60 })
}

/** "At 21:14" / "During the game" (local time of the reader's PC). */
export function whenText(w: Words, at: string | null): string {
  if (at === null) return w.t('recap.slow.during')
  const ms = Date.parse(at)
  if (Number.isNaN(ms)) return w.t('recap.slow.during')
  return w.t('recap.slow.at', { time: w.fmt.time(ms, { hour: '2-digit', minute: '2-digit' }) })
}

/** What happened, without the cause. */
export function momentWhat(w: Words, m: SlowdownMoment): string {
  const { t } = w
  const when = whenText(w, m.at)
  const n = (v: number): string => w.fmt.number(Math.round(v))
  const dur = shortDuration(t, m.seconds)
  switch (m.kind) {
    case 'fps-drop':
      return m.value === null ? t('recap.slow.fpsNoValue', { when, dur }) : m.normal !== null ? t('recap.slow.fps', { when, from: n(m.normal), to: n(m.value), dur }) : t('recap.slow.fpsTo', { when, to: n(m.value), dur })
    case 'hitch':
      return t('recap.slow.hitch', { when, ms: n(m.value ?? 0) })
    case 'ping':
      return m.value === null ? t('recap.slow.pingNoValue', { when, dur }) : m.normal !== null ? t('recap.slow.ping', { when, from: n(m.normal), to: n(m.value), dur }) : t('recap.slow.pingTo', { when, to: n(m.value), dur })
    case 'throttle': {
      const c = m.cause.type === 'throttle' ? m.cause : null
      const part = c?.scope === 'cpu' ? 'Cpu' : 'Gpu'
      const kind = c?.kind ?? 'unknown'
      if (kind === 'thermal' && part === 'Gpu' && c?.tempC != null) return t('recap.slow.thermalGpuTemp', { when, temp: n(c.tempC), dur })
      const key = kind === 'thermal' ? `thermal${part}` : kind === 'power-limit' ? `power${part}` : kind === 'power-mode' ? 'powerMode' : `unknown${part}`
      return t(`recap.slow.th.${key}` as 'recap.slow.th.thermalGpu', { when, dur })
    }
  }
}

/** The recorded cause in words: a fact that was read, or "cause not recorded". */
export function causeText(w: Words, c: SlowdownCause): string {
  const { t } = w
  const p = (v: number): string => w.fmt.percent(Math.round(v))
  switch (c.type) {
    case 'program': {
      const name = displayName(c.name)
      if (c.what === 'disk') return c.sure === 'dominant' ? t('recap.slow.cause.disk', { name, pct: p(c.pct) }) : t('recap.slow.cause.diskSameTime', { name, pct: p(c.pct) })
      return c.sure === 'dominant' ? t('recap.slow.cause.cpu', { name, pct: p(c.pct) }) : t('recap.slow.cause.cpuSameTime', { name, pct: p(c.pct) })
    }
    case 'tab':
      return t('recap.slow.cause.tab', { host: c.host, pct: p(c.pct) })
    case 'kind':
      return c.sure === 'dominant' ? t(`recap.slow.kind.${c.kind}`) : t('recap.slow.cause.sameTime', { what: t(`recap.slow.kind.${c.kind}`) })
    case 'throttle':
      // The sentence itself already says why (heat, power limit, power mode); only "unknown" has no recorded reason.
      return t('recap.slow.cause.none')
    case 'none':
      return t('recap.slow.cause.none')
  }
}

/** The whole line: "At 21:14 FPS fell from 140 to 60 for 8 s: chrome.exe used 40% of the CPU". */
export function momentSentence(w: Words, m: SlowdownMoment): string {
  if (m.cause.type === 'throttle' && m.cause.kind !== 'unknown') return w.t('recap.slow.lineOnly', { what: momentWhat(w, m) })
  return w.t('recap.slow.line', { what: momentWhat(w, m), cause: causeText(w, m.cause) })
}

/** What to turn on / what is known, for a moment with no recorded cause (empty otherwise). */
export function momentHints(w: Words, m: SlowdownMoment): string[] {
  const c = m.cause
  if (c.type === 'none') return c.hints.map((h) => hintText(w.t, h))
  if (c.type === 'throttle' && c.kind === 'unknown') return c.missing.length > 0 ? c.missing.map((x) => missingText(x, w.t)) : [w.t('recap.slow.hint.throttleUnknown')]
  return []
}

export function hintText(t: Translate, h: SlowdownHint): string {
  return t(`recap.slow.hint.${h}`)
}

// recapsafe: begin
/** The plain-words line shown where "What slowed you down" would be. */
export function slowdownsFailureText(t: Translate, f: SlowdownsFailure): string {
  return t(`recap.slow.failed.${f.code}`, { reason: f.reason })
}

/**
 * What the section shows. Advanced lists the moments itself, so the summary is only shown without a list.
 * Basic shows the summary; once "See why" opens the list (which starts with the worst moment), the summary
 * only counts the moments instead of repeating the worst one.
 */
export interface SlowdownView {
  summary: 'full' | 'count' | null
  /** Basic's "See why" button. */
  toggle: boolean
  list: boolean
  footHints: readonly SlowdownHint[]
}

export function slowdownView(s: RecapSlowdowns, advanced: boolean, open: boolean): SlowdownView {
  const hasMore = s.moments.length > 0 || s.status === 'no-data'
  const list = advanced ? s.moments.length > 0 || s.hints.length > 0 : hasMore && open
  const summary = advanced ? (s.status !== 'some' ? 'full' : null) : list && s.status === 'some' && s.moments.length > 0 ? 'count' : 'full'
  const footHints = s.status === 'no-data' || advanced ? s.hints : []
  return { summary, toggle: !advanced && hasMore, list, footHints }
}

/** Basic's line while the list is open: how many moments, without repeating the first one. */
export function slowdownCount(t: Translate, s: RecapSlowdowns): string {
  return t('recap.slow.count', { count: s.total })
}
// recapsafe: end

/** Basic's one line. */
export function slowdownSummary(w: Words, s: RecapSlowdowns): string {
  const { t } = w
  if (s.status === 'smooth') return s.recorded.ping ? t('recap.slow.smoothPing') : t('recap.slow.smooth')
  if (s.status === 'no-data') return t('recap.slow.noData')
  const first = s.moments[0]
  if (!first) return t('recap.slow.noData')
  return t('recap.slow.worst', { count: s.total, line: momentSentence(w, first) })
}
