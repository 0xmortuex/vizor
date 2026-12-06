import type { Translate } from '../../../shared/i18n'
import type { BoostConfig } from '../../../shared/schemas'

/** The game the Boost page shows: the one that was picked if it still exists, otherwise the first game. */
export function resolveBoostGameId(pickedId: string, games: readonly { id: string }[]): string {
  return games.some((g) => g.id === pickedId) ? pickedId : (games[0]?.id ?? '')
}

/**
 * What the basic boost does for a game, one plain line per thing it changes (the Basic level's summary
 * under the big Boost switch). Empty lists and switched-off parts are left out; with nothing set up, one
 * line says so.
 */
export function boostSummaryLines(bc: Pick<BoostConfig, 'closeApps' | 'suspendApps' | 'relaunchClosed' | 'raisePriority' | 'powerPlan'>, t: Translate): string[] {
  const lines: string[] = []
  if (bc.closeApps.length > 0) {
    lines.push(t('boost.sum.close', { count: bc.closeApps.length, names: bc.closeApps.join(', ') }))
    if (bc.relaunchClosed) lines.push(t('boost.sum.relaunch'))
  }
  if (bc.suspendApps.length > 0) lines.push(t('boost.sum.suspend', { count: bc.suspendApps.length, names: bc.suspendApps.join(', ') }))
  if (bc.raisePriority) lines.push(t('boost.sum.priority'))
  if (bc.powerPlan !== 'none') lines.push(t('boost.sum.power', { plan: bc.powerPlan === 'ultimate' ? t('boost.settings.power.ultimate') : t('boost.settings.power.high') }))
  if (lines.length === 0) lines.push(t('boost.sum.nothing'))
  return lines
}

/**
 * The order of the background-app checklist of the advanced boost: what is ticked or running now first
 * (the ones a player cares about), then the rest, each group in the fixed list's own order.
 */
export function orderBackgroundApps(all: readonly string[], ticked: readonly string[], running: readonly string[]): string[] {
  const tick = new Set(ticked)
  const run = new Set(running)
  const rank = (n: string): number => (tick.has(n) && run.has(n) ? 0 : run.has(n) ? 1 : tick.has(n) ? 2 : 3)
  return all
    .map((n, i) => ({ n, i, r: rank(n) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.n)
}
