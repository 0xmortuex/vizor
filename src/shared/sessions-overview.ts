/**
 * The Sessions page's Basic tiles: the play time this week over every game, and the most played game.
 * Built on gameTotals (sessions-logic.ts), so the tiles and the "Time per game" table agree.
 */
import type { GameTotals } from './sessions-logic'

export interface SessionsOverview {
  /** Play time since the start of this week, all games together. */
  weekMs: number
  /** The game with the most play time in the whole history (gameTotals' first row), or null with no history. */
  topGame: { name: string; totalMs: number; sessions: number } | null
}

export function sessionsOverview(totals: readonly GameTotals[]): SessionsOverview {
  const weekMs = totals.reduce((sum, g) => sum + g.weekMs, 0)
  const top = totals[0]
  return { weekMs, topGame: top ? { name: top.gameName, totalMs: top.totalMs, sessions: top.sessions } : null }
}
