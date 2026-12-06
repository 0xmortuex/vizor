/**
 * The Doctor's "Game readiness" rows for the anti-cheat gate: one row per scanned item and one
 * row for the games that have a kernel anti-cheat. Rows only; nothing is changed.
 */
// acgate: begin
import type { DoctorCheck } from '../../shared/doctor'
import { featureList, gateModeLabel, rowWantsAttention, type DriverRow, type DriverScanResult, type GateGameRow } from '../../shared/acgate'
import type { MessageKey } from '../../shared/i18n'
import { t } from '../i18n'

const GROUP = 'game-ready' as const

// uxfix: begin
/**
 * What to do for each row of the bundled table, in plain words and in the person's language. The
 * table's own (English) texts stay as the Debug-level citation. tests/acgate-doctor-rows.test.ts
 * checks that every row of the table has one.
 */
type RowTodoKey = Extract<MessageKey, `games.doctor.todo.${string}`>
export const ROW_TODO: Readonly<Record<string, RowTodoKey>> = {
  windivert: 'games.doctor.todo.windivert',
  winring0: 'games.doctor.todo.winring0',
  rtcore: 'games.doctor.todo.rtcore',
  rtss: 'games.doctor.todo.rtss',
  cheatengine: 'games.doctor.todo.cheatengine',
  processhacker: 'games.doctor.todo.processhacker',
  testsigning: 'games.doctor.todo.testsigning',
  secureboot: 'games.doctor.todo.secureboot',
  blocklist: 'games.doctor.todo.blocklist'
}

/** Why the block list matters for a game with this anti-cheat, in plain words (one per expectedBy product). */
export const BLOCKLIST_WHY: Readonly<Record<string, Extract<MessageKey, `games.doctor.blocklist.why${string}`>>> = {
  vanguard: 'games.doctor.blocklist.whyVanguard'
}

function todoFor(r: DriverRow): string {
  const key = ROW_TODO[r.id]
  // A row the table gained after this list: its own (English) text says what to do.
  return key ? t(key) : r.gccText
}

/** The citation shown at the Debug level: why, source, review date, and what Vizor itself does. */
function sourceOf(r: DriverRow): string {
  const own = t('games.doctor.source', { why: r.why, source: r.source, date: r.reviewed, vizor: r.gccText })
  const extra = r.expectedBy.map((e) => t('games.doctor.sourceExpected', { product: e.product, text: e.text, source: e.source, date: e.reviewed }))
  return [own, ...extra].join(' ')
}

/** The block list row: a finding only for a game whose anti-cheat is documented to need it, otherwise information. */
function blocklistCheck(r: DriverRow, games: readonly GateGameRow[]): DoctorCheck {
  const base = { id: `acgate-${r.id}`, group: GROUP, title: t('games.doctor.blocklist.title'), source: sourceOf(r) }
  if (r.state === 'unknown') return { ...base, status: 'pass', info: true, detail: r.detail, todo: null }
  if (!r.attention) return { ...base, status: 'pass', detail: r.detail, todo: null }
  const hit = games.filter((g) => rowWantsAttention(r, [g.productId]))
  if (hit.length === 0) return { ...base, status: 'pass', info: true, detail: t('games.doctor.blocklist.notNeeded'), todo: null }
  const products = [...new Set(hit.map((g) => g.productId))].filter((p): p is string => p !== null)
  const why = products.map((p) => {
    const key = BLOCKLIST_WHY[p]
    return key ? t(key) : (r.expectedBy.find((e) => e.product === p)?.text ?? '')
  })
  return {
    ...base,
    status: 'warn',
    detail: t('games.doctor.blocklist.needed', { games: hit.map((g) => t('games.doctor.gameWithAc', { game: g.gameName, anticheat: g.anticheat })).join('; '), why: why.join(' ') }),
    todo: t('games.doctor.todo.blocklist')
  }
}

/**
 * One row per scanned item. Basic shows the plain words (what was seen, what to do); the table's
 * reasons and sources are the Debug-level `source`. `games` decides whether a row that matters only
 * for some anti-cheats (the block list) is a finding or information.
 */
export function driverScanChecks(scan: DriverScanResult, games: readonly GateGameRow[]): DoctorCheck[] {
  return scan.rows.map((r): DoctorCheck => {
    if (r.expectedBy.length > 0) return blocklistCheck(r, games)
    // the label is the bundled table's own data (a product or setting name)
    const base = { id: `acgate-${r.id}`, group: GROUP, title: t('games.doctor.rowTitle', { label: r.label }), source: sourceOf(r) }
    if (r.state === 'unknown') return { ...base, status: 'pass', detail: r.detail, todo: null }
    if (r.attention) return { ...base, status: 'warn', detail: r.detail, todo: todoFor(r) }
    return { ...base, status: 'pass', detail: r.detail, todo: null }
  })
}
// uxfix: end

export function gameAntiCheatCheck(rows: readonly GateGameRow[]): DoctorCheck {
  const kernel = rows.filter((r) => r.kernel === true)
  if (rows.length === 0) {
    return { id: 'acgate-games', group: GROUP, title: t('games.doctor.gamesTitle'), status: 'pass', detail: t('games.doctor.noGames'), todo: null }
  }
  if (kernel.length === 0) {
    return {
      id: 'acgate-games',
      group: GROUP,
      title: t('games.doctor.gamesTitle'),
      status: 'pass',
      detail: t('games.doctor.noKernel'),
      todo: null
    }
  }
  const lines = kernel.map((r) => {
    const p = { game: r.gameName, anticheat: r.anticheat, mode: gateModeLabel(r.mode, t) }
    if (r.risky.length > 0) {
      const features = featureList(r.risky, t)
      return r.stopBypass ? t('games.doctor.gameLineStopRisky', { ...p, features }) : t('games.doctor.gameLineRisky', { ...p, features })
    }
    return r.stopBypass ? t('games.doctor.gameLineStop', p) : t('games.doctor.gameLine', p)
  })
  const attention = kernel.some((r) => r.risky.length > 0 && r.mode === 'off')
  return {
    id: 'acgate-games',
    group: GROUP,
    title: t('games.doctor.gamesTitle'),
    status: attention ? 'warn' : 'pass',
    detail: `${lines.join('. ')}.`,
    todo: attention ? t('games.doctor.gamesTodo') : null
  }
}
// acgate: end
