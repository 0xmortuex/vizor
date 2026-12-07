/** latbadge: the present-mode row of the overlay card (overlay-view.tsx). Plain .ts so the tests can import it. */
import type { I18n } from '../../shared/i18n'
import type { PresentModeView } from '../../shared/present-mode'

export interface PresentModeRow {
  k: string
  v: string
  /** True when v is a reason (no mode yet). */
  why: boolean
  /** The plain-language explanation (tooltip in the app's preview). */
  title: string
  /** Drawn in the theme's good or warning colour; absent for a mode with nothing to say. */
  tone?: 'good' | 'warn'
}

/** The present-mode badge: the mode in plain words, its explanation as the tooltip. */
export function presentModeRow(view: PresentModeView | null, t: I18n['t']): PresentModeRow {
  const k = t('latbadge.row.k')
  if (view === null) return { k, v: t('latbadge.row.noData'), why: true, title: t('latbadge.row.noDataLong') }
  const row: PresentModeRow = { k, v: t(`latbadge.mode.${view.kind}`), why: false, title: t(`latbadge.explain.${view.kind}`) }
  if (view.tone !== 'neutral') row.tone = view.tone
  return row
}
