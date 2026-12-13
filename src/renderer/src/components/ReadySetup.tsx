/**
 * The Ready check at the top of the Dashboard: Ready / Almost ready / Needs attention, built from signals
 * the app already has, with one button for the most useful next step. (The three-step "Set up" card that
 * sat below it was replaced by the setup wizard, components/Wizard.tsx.) The rules are in
 * src/shared/friendly.ts and are unit tested.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { deriveReadyCheck, type ReadyInput } from '../../../shared/friendly'
import type { DoctorReport } from '../../../shared/doctor'
import { invoke, on } from '../api'
import { useApp } from '../state'
import { useT } from '../i18n'
import { Button } from './ui'
import { PageHero, ReadyRing } from './ds' // layout; planc: ReadyRing
import { ForecastSummary, type ForecastState } from './ForecastPanel' // forecast
import { ReadyFolded, ReadyGotIt, useForecasts, useReadyHide } from './ReadyHide' // dashwarn
import './friendly.css'

/**
 * The newest saved Doctor scan's counts (planc: read, never run: the Dashboard no longer scans on open). `null` while
 * unread, when the Doctor never ran, or when the read failed; a newly finished scan is read again.
 */
function useDoctorCounts(): { counts: ReadyInput['doctor']; settled: boolean; passed: number | null; total: number | null } { // dashwarn: settled = read or failed ("Got it" waits for it)
  const [report, setReport] = useState<DoctorReport | null>(null)
  const [settled, setSettled] = useState(false) // dashwarn
  useEffect(() => {
    let alive = true
    const load = (): void => {
      invoke('doctor:report', null).then(
        (r) => {
          if (!alive) return
          setReport(r)
          setSettled(true)
        },
        () => alive && setSettled(true) // the Doctor page shows why it could not be read; the Ready check just leaves it out
      )
    }
    load()
    const off = on('doctor:last', load)
    return () => {
      alive = false
      off()
    }
  }, [])
  if (!report) return { counts: null, settled, passed: null, total: null }
  const audio = report.checks.filter((c) => c.group === 'audio')
  return { settled: true, passed: report.counts.pass, total: report.counts.pass + report.counts.warn + report.counts.fail, counts: {
    fail: report.counts.fail,
    warn: report.counts.warn,
    audioFail: audio.filter((c) => c.status === 'fail').length,
    audioWarn: audio.filter((c) => c.status === 'warn').length
  } }
}

// forecast: begin (one line per game under the Ready check; the details are on the game's card)
function ForecastLine({ gameId, name, state }: { gameId: string; name: string; state: ForecastState }): ReactNode { // dashwarn: state read once for the card
  const { go } = useApp()
  const t = useT()
  return (
    <li className="ready-forecast" data-testid={`ready-forecast-${gameId}`}>
      <span>{t('dashboard.readyCard.forecastGame', { name })}</span>
      <ForecastSummary state={state} />
      <Button size="small" variant="ghost" onClick={() => go('games')}>
        {t('common.details')}
      </Button>
    </li>
  )
}
// forecast: end

export function ReadyCard(): ReactNode {
  const { data, status, go, info } = useApp()
  const t = useT()
  const { counts: doctor, settled: doctorSettled, passed, total } = useDoctorCounts() // dashwarn; planc: passed/total for the ring
  const hotkeyProblem = status.hotkeys.overlay ?? status.hotkeys.gamma ?? status.hotkeys.crosshair
  // Safe mode reports the helper as "safe-mode" and every hotkey as off: nothing there needs fixing.
  const r = deriveReadyCheck({
    helper: status.helper.state,
    gameCount: data.games.length,
    overlayFps: status.overlay.fps,
    hotkeyProblem,
    doctor,
    lastError: status.lastError,
    safeMode: info.safeMode
  }, t)
  // dashwarn: begin ("Got it" folds the card to one line until something new or worse appears)
  const shownGames = data.games.slice(0, 3)
  const forecasts = useForecasts(shownGames.map((g) => g.id))
  const hide = useReadyHide(r, doctor, forecasts, doctorSettled)
  if (hide.kind === 'loading') return null
  // layout: folded, the hero shrinks to one line
  if (hide.kind === 'folded') return (
    <PageHero compact className="ready-hero" tone="warn" icon={TriangleAlert} label={t('dashboard.readyCard.aria')}>
      <ReadyFolded total={hide.total} onShow={hide.show} />
    </PageHero>
  )
  // dashwarn: end
  // layout: the Dashboard's hero: readiness, the reasons, the per-game forecasts, the next step and "Got it"
  return (
    <PageHero
      className="ready-hero"
      label={t('dashboard.readyCard.aria')}
      tone={r.state === 'ready' ? 'ok' : r.state === 'almost' ? 'warn' : 'danger'}
      visual={<ReadyRing passed={passed} total={total} label={passed !== null && total !== null ? t('layout.ring.label', { passed, total }) : t('layout.live.doctorNever')} />} // planc: the last Doctor scan's passed checks
      eyebrow={t('layout.dash.eyebrow')}
      title={r.headline}
      state={r.state}
      actions={
        (r.next?.target.kind === 'page' || hide.kind === 'shown') && (
          <>
            {/* dashwarn: the next step and "Got it" */}
            {r.next && r.next.target.kind === 'page' && (
              <Button variant="primary" onClick={() => r.next && r.next.target.kind === 'page' && go(r.next.target.page)}>
                {r.next.label}
              </Button>
            )}
            {hide.kind === 'shown' && <ReadyGotIt onHide={hide.hide} ready={hide.complete} />}
          </>
        )
      }
    >
      {r.state === 'ready' ? (
        <p className="ready-sub">{t('dashboard.readyCard.allGood')}</p>
      ) : (
        <ul>
          {r.reasons.slice(0, 3).map((x) => (
            <li key={x.id}>{x.text}</li>
          ))}
        </ul>
      )}
      {/* forecast: begin */}
      {data.games.length > 0 && (
        <ul className="ready-forecasts" aria-label={t('dashboard.readyCard.beforePlay')}>
          {shownGames.map((g) => (
            <ForecastLine key={g.id} gameId={g.id} name={g.name} state={forecasts[g.id] ?? { kind: 'loading' }} />
          ))}
        </ul>
      )}
      {/* forecast: end */}
    </PageHero>
  )
}
