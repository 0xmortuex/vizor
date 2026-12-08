/** bound: the CPU-/GPU-limited row of the overlay card (overlay-view.tsx). Plain .ts so the tests can import it. */
import type { I18n } from '../../shared/i18n'
import type { BoundLive } from '../../shared/bound'

export interface BoundRow {
  k: string
  v: string
  why: false
  /** The plain-language explanation (tooltip in the app's preview). */
  title: string
  tone?: 'warn'
}

/**
 * The badge row, or null when there is nothing to show: the badge is off (undefined), no capture shows
 * FPS (null), the first frames are still being read, or PresentMon gives no GPU busy time (never a guess).
 */
export function boundRow(live: BoundLive | null | undefined, t: I18n['t']): BoundRow | null {
  if (live == null || live.status !== 'ok') return null
  const state = live.view.state
  const row: BoundRow = { k: t('bound.row.k'), v: t(`bound.state.${state}`), why: false, title: t(`bound.explain.${state}`) }
  if (state === 'cpu') row.tone = 'warn'
  return row
}
