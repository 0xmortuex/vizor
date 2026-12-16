/**
 * Driver before/after verdict (plan F): for each game played on both the previous and the current graphics
 * driver, compare its average FPS and 1% lows. Each session carries the driver it started on
 * (context.gpuDriver, read once at start). Warm-up sessions (the first launch after a shader clean or a driver
 * change) are left out: they stutter while the shaders rebuild. Pure: no files, no clock.
 *
 * The two drivers are the newest session's driver and the one before it, as runs in time: after a rollback
 * (A → B → A) the comparison is B → A, using only the sessions since the switch back.
 *
 * The rule: a change is real only when the means differ by at least 5% AND by more than twice the standard
 * error of the difference, 2·√(sd₁²/n₁ + sd₂²/n₂). The second part keeps a game whose FPS swings a lot from
 * session to session (different maps, modes) from being called slower on a few unlucky runs. Each driver
 * needs at least 3 sessions with frame data.
 */
import type { Translate } from './i18n'
import type { DoctorCheck } from './doctor'
import { shownDriverVersion } from './driver'
import type { SessionRecord } from './sessions'

export const VERDICT_MIN_SESSIONS = 3
export const VERDICT_MIN_CHANGE = 0.05

export type VerdictMetric = 'avgFps' | 'low1Fps'

export type GameVerdict =
  /** A real change of `metric`; `pct` is signed whole percent (after against before). */
  | { kind: 'worse' | 'better'; metric: VerdictMetric; pct: number }
  /** No real change; `pct` is the larger of the two changes, unsigned whole percent. */
  | { kind: 'same'; pct: number }
  /** Fewer than VERDICT_MIN_SESSIONS sessions with frame data on one of the drivers. */
  | { kind: 'few' }

export interface DriverGameRow {
  gameId: string
  gameName: string
  /** Sessions with frame data (warm-ups left out) on the previous and the current driver. */
  before: number
  after: number
  verdict: GameVerdict
}

export interface DriverVerdict {
  from: string
  to: string
  /** Every game played on both drivers: worse first, then better, the same, too few; by name within each. */
  games: DriverGameRow[]
}

export function isWarmup(s: Pick<SessionRecord, 'warmup'>): boolean {
  return s.warmup === true
}

function meanSd(xs: readonly number[]): { mean: number; variance: number } {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  const variance = xs.length < 2 ? 0 : xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)
  return { mean, variance }
}

/** The change of `after` against `before` (a fraction) and whether it is real by the rule above; null with too few values. */
export function compareRuns(before: readonly number[], after: readonly number[]): { change: number; real: boolean } | null {
  if (before.length < VERDICT_MIN_SESSIONS || after.length < VERDICT_MIN_SESSIONS) return null
  const b = meanSd(before)
  const a = meanSd(after)
  if (b.mean <= 0) return null
  const change = (a.mean - b.mean) / b.mean
  const se = Math.sqrt(b.variance / before.length + a.variance / after.length)
  return { change, real: Math.abs(change) >= VERDICT_MIN_CHANGE && Math.abs(a.mean - b.mean) > 2 * se }
}

function values(list: readonly SessionRecord[], metric: VerdictMetric): number[] {
  return list.flatMap((s) => {
    const v = s.summary?.[metric]
    return typeof v === 'number' ? [v] : []
  })
}

function gameVerdict(before: readonly SessionRecord[], after: readonly SessionRecord[]): GameVerdict {
  const avg = compareRuns(values(before, 'avgFps'), values(after, 'avgFps'))
  if (avg === null) return { kind: 'few' }
  const low = compareRuns(values(before, 'low1Fps'), values(after, 'low1Fps'))
  const found = [{ metric: 'avgFps' as const, ...avg }, ...(low ? [{ metric: 'low1Fps' as const, ...low }] : [])]
  const real = found.filter((f) => f.real)
  const worst = real.filter((f) => f.change < 0).sort((x, y) => x.change - y.change)[0]
  if (worst) return { kind: 'worse', metric: worst.metric, pct: Math.round(worst.change * 100) }
  const best = real.filter((f) => f.change > 0).sort((x, y) => y.change - x.change)[0]
  if (best) return { kind: 'better', metric: best.metric, pct: Math.round(best.change * 100) }
  return { kind: 'same', pct: Math.round(Math.max(...found.map((f) => Math.abs(f.change))) * 100) }
}

const ORDER: Record<GameVerdict['kind'], number> = { worse: 0, better: 1, same: 2, few: 3 }

/** The verdict over the whole history (any order); null when no session ran on a driver before the newest one. */
export function driverVerdict(sessions: readonly SessionRecord[]): DriverVerdict | null {
  const known = sessions.filter((s) => s.context?.gpuDriver !== undefined).sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  const last = known[known.length - 1]
  if (!last) return null
  const to = last.context?.gpuDriver as string
  let i = known.length - 1
  while (i >= 0 && known[i]?.context?.gpuDriver === to) i--
  const prev = known[i]
  if (!prev) return null
  const from = prev.context?.gpuDriver as string
  const after = known.slice(i + 1)
  let j = i
  while (j >= 0 && known[j]?.context?.gpuDriver === from) j--
  const before = known.slice(j + 1, i + 1)
  const games: DriverGameRow[] = []
  for (const gameId of new Set(after.map((s) => s.gameId))) {
    const b = before.filter((s) => s.gameId === gameId)
    if (b.length === 0) continue
    const a = after.filter((s) => s.gameId === gameId)
    const bCounted = b.filter((s) => !isWarmup(s))
    const aCounted = a.filter((s) => !isWarmup(s))
    games.push({
      gameId,
      gameName: (a[a.length - 1] as SessionRecord).gameName,
      before: values(bCounted, 'avgFps').length,
      after: values(aCounted, 'avgFps').length,
      verdict: gameVerdict(bCounted, aCounted)
    })
  }
  games.sort((x, y) => ORDER[x.verdict.kind] - ORDER[y.verdict.kind] || x.gameName.localeCompare(y.gameName))
  return { from, to, games }
}

/** The change chip of one game, e.g. "1% lows −11%", "±1%", "not enough sessions yet". */
export function verdictChip(t: Translate, v: GameVerdict): string {
  switch (v.kind) {
    case 'few':
      return t('driver.verdict.few')
    case 'same':
      return t('driver.verdict.same', { pct: v.pct })
    default:
      return t(`driver.verdict.metric.${v.metric}`, { pct: `${v.pct > 0 ? '+' : '−'}${Math.abs(v.pct)}` })
  }
}

/**
 * The Doctor row (Driver A): only when a game got clearly worse (warn, with "Driver options") or, with none
 * worse, clearly better (pass). Null when there is no comparison or no real change.
 */
export function driverVerdictCheck(t: Translate, v: DriverVerdict | null): DoctorCheck | null {
  if (v === null) return null
  const row = v.games.find((g) => g.verdict.kind === 'worse') ?? v.games.find((g) => g.verdict.kind === 'better')
  if (!row || (row.verdict.kind !== 'worse' && row.verdict.kind !== 'better')) return null
  const worse = row.verdict.kind === 'worse'
  const others = v.games.filter((g) => g !== row && g.verdict.kind !== 'few').map((g) => `${g.gameName}: ${verdictChip(t, g.verdict)}`)
  const vars = { to: shownDriverVersion(v.to), from: shownDriverVersion(v.from), game: row.gameName, metric: t(`driver.verdict.name.${row.verdict.metric}`), pct: Math.abs(row.verdict.pct), before: row.before, after: row.after }
  const detail = t(worse ? 'driver.verdict.doc.worseDetail' : 'driver.verdict.doc.betterDetail', vars)
  return {
    id: 'driver-verdict',
    group: 'system',
    title: t(worse ? 'driver.verdict.doc.worseTitle' : 'driver.verdict.doc.betterTitle', vars),
    status: worse ? 'warn' : 'pass',
    detail: others.length > 0 ? `${detail} ${t('driver.verdict.doc.others', { list: others.join(', ') })}` : detail,
    todo: worse ? t('driver.verdict.doc.todo', { from: shownDriverVersion(v.from) }) : null
  }
}
