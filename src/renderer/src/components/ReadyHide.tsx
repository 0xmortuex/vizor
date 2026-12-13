/**
 * dashwarn: "Got it" on the Dashboard's readiness card. After it, the card folds to one quiet line
 * ("Readiness: 5 things to watch · Show") until the findings hold something new or worse; the rules are in
 * src/shared/ready-hide.ts. The fingerprint is kept in guide.json. "Ready" is never folded.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import type { ReadyInput, ReadyResult } from '../../../shared/friendly'
import { findingTotal, hideFingerprint, isNewOrWorse, readyFindings } from '../../../shared/ready-hide'
import { invoke } from '../api'
import { useGuide } from '../hooks'
import { useI18n, useT } from '../i18n'
import { useApp } from '../state'
import type { ForecastState } from './ForecastPanel'
import { Button } from './ui'

/** The forecasts of the card's games, read once per game list and language (the main process caches them a minute). */
export function useForecasts(gameIds: readonly string[]): Record<string, ForecastState> {
  const { lang } = useI18n()
  const key = gameIds.join('|')
  const [states, setStates] = useState<Record<string, ForecastState>>({})
  useEffect(() => {
    let alive = true
    const ids = key === '' ? [] : key.split('|')
    setStates(Object.fromEntries(ids.map((id) => [id, { kind: 'loading' } as ForecastState])))
    for (const id of ids) {
      invoke('forecast:get', id).then(
        (forecast) => alive && setStates((s) => ({ ...s, [id]: { kind: 'ready', forecast } })),
        (err: unknown) => alive && setStates((s) => ({ ...s, [id]: { kind: 'error', message: err instanceof Error ? err.message : String(err) } }))
      )
    }
    return () => {
      alive = false
    }
  }, [key, lang])
  return states
}

export type ReadyHideView =
  | { kind: 'loading' }
  | { kind: 'folded'; total: number; show: () => void }
  /** `complete`: the Doctor and every forecast were read (or failed), so "Got it" keeps the whole picture. */
  | { kind: 'shown'; hide: () => void; complete: boolean }
  | { kind: 'plain' }

/** Whether the card is folded, and the "Got it" / "Show" actions. */
export function useReadyHide(r: ReadyResult, doctor: ReadyInput['doctor'], forecasts: Record<string, ForecastState>, doctorSettled: boolean): ReadyHideView {
  const { run } = useApp()
  const t = useT()
  const guide = useGuide()
  const [expanded, setExpanded] = useState(false)
  const findings = useMemo(
    () =>
      readyFindings(
        r.reasons,
        doctor,
        Object.entries(forecasts).map(([gameId, s]) => ({ gameId, items: s.kind === 'ready' ? s.forecast.items : null }))
      ),
    [r.reasons, doctor, forecasts]
  )
  // Until guide.json is read the card waits (no flash of a card that is hidden). A read error shows the card.
  if (guide.state === null && guide.error === null) return { kind: 'loading' }
  if (r.state === 'ready') return { kind: 'plain' }
  const hidden = guide.state?.file.readyHidden
  const hide = (): void => {
    void run(t('dashwarn.ready.hideRun'), async () => {
      await guide.update({ readyHidden: hideFingerprint(findings, hidden) })
      setExpanded(false)
    })
  }
  if (hidden !== undefined && !expanded && !isNewOrWorse(findings, hidden)) {
    return { kind: 'folded', total: findingTotal(findings), show: () => setExpanded(true) }
  }
  const complete = doctorSettled && Object.values(forecasts).every((s) => s.kind !== 'loading')
  return { kind: 'shown', hide, complete }
}

/** The one quiet line left after "Got it". */
export function ReadyFolded({ total, onShow }: { total: number; onShow: () => void }): ReactNode {
  const t = useT()
  return (
    <p className="ready-folded" data-testid="ready-folded">
      <span>{t('dashwarn.ready.folded', { count: total })}</span>
      <span aria-hidden="true"> · </span>
      <button type="button" className="link-btn" onClick={onShow} aria-label={t('dashwarn.ready.showAria')}>
        {t('dashwarn.ready.show')}
      </button>
    </p>
  )
}

export function ReadyGotIt({ onHide, ready }: { onHide: () => void; ready: boolean }): ReactNode {
  const t = useT()
  return (
    <Button variant="ghost" icon={Check} onClick={onHide} disabled={!ready} title={ready ? t('dashwarn.ready.gotItHint') : t('dashwarn.ready.gotItWait')} data-testid="ready-got-it">
      {t('dashwarn.ready.gotIt')}
    </Button>
  )
}
