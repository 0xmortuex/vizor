/**
 * Game recap on the Dashboard: how the last game ran, in plain words (Basic), with charts and the boost
 * comparison per session (Advanced) and the raw numbers (Debug). The data comes from recap.json
 * (src/main/recap/); the chart reads the session history. Nothing here measures anything.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { ClipboardList } from 'lucide-react'
import { boostAnswer, boostTone, type Recap, type RecapBoostCheck, type RecapSnapshot } from '../../../shared/recap'
import { confidenceLabel, MIN_SESSION_MS } from '../../../shared/regression'
import { durationText } from '../../../shared/sessions-logic'
import type { SessionRecord } from '../../../shared/sessions'
import type { Translate, I18n } from '../../../shared/i18n'
import { errorMessage, invoke, on } from '../api'
import { useSessions } from '../hooks'
import { useI18n } from '../i18n'
import { Level, useLevel } from '../levels'
import { useApp } from '../state'
import { SettingRow, StatusChip, Tile, TileGrid } from '../components/ds'
import { RecapSlowdowns } from '../components/RecapSlowdowns' // lagwhy
import { RecapBound } from './bound/RecapBound' // bound
import { DlPauseSuggestion } from './dlpause/DlPauseSuggestion' // dlpause
import './dlpause/dlpause.css' // dlpause
import { AsyncButton, Button, Card, Notice, Switch } from '../components/ui'
import './recap.css'
import { ObsRecapLines } from './obs/ObsRecapLines' // obs
import { Cs2RecapClips } from './cs2clips/Cs2RecapClips' // cs2clips

/** The recap file's state; follows the main process. */
export function useRecap(): { snapshot: RecapSnapshot | null; error: string | null } {
  const [snapshot, setSnapshot] = useState<RecapSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('recap:get').then(
      (s) => alive && setSnapshot(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    const off = on('recap:snapshot', setSnapshot)
    return () => {
      alive = false
      off()
    }
  }, [])
  return { snapshot, error }
}

const whole = (fmt: I18n['fmt'], v: number): string => fmt.number(Math.round(v))

function chipFor(t: Translate, c: RecapBoostCheck): { tone: 'ok' | 'warn' | 'info'; text: string } {
  const text = c.overall === 'better' ? t('recap.chip.better') : c.overall === 'worse' ? t('recap.chip.worse') : c.overall === 'not-enough' ? t('recap.chip.notEnough') : t('recap.chip.unclear')
  return { tone: boostTone(c), text }
}

/** Average FPS of this game's recent sessions; filled bars had the boost on, the outlined one is this session. */
function SessionChart({ recap, sessions }: { recap: Recap; sessions: readonly SessionRecord[] }): ReactNode {
  const { t, fmt } = useI18n()
  const titleId = useId()
  const points = sessions
    .filter((s) => s.gameId === recap.gameId && s.summary !== null && s.summary.avgFps !== null && s.endedAt <= recap.endedAt)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .slice(-12)
  if (points.length === 0) return <p className="muted small recap-gap">{t('recap.adv.noChart')}</p>
  const W = 600
  const H = 140
  const gap = 8
  const max = Math.max(...points.map((s) => s.summary?.avgFps ?? 0), 1)
  const bw = (W - gap * (points.length - 1)) / points.length
  return (
    <figure className="recap-chart" aria-labelledby={titleId}>
      <figcaption id={titleId} className="small muted">
        {t('recap.adv.chartTitle')}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={t('recap.adv.chartAria', { count: points.length, game: recap.gameName })}>
        {points.map((s, i) => {
          const v = s.summary?.avgFps ?? 0
          const h = Math.max(2, (v / max) * H)
          const x = i * (bw + gap)
          const mine = s.id === recap.sessionId
          return (
            <g key={s.id}>
              <rect className="recap-bar" data-boost={s.applied.boost} data-this={mine} x={x} y={H - h} width={bw} height={h} rx={3}>
                <title>{`${fmt.date(new Date(s.endedAt), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}: ${t('recap.fps.value', { n: whole(fmt, v) })}`}</title>
              </rect>
              <text className="recap-bar-label" x={x + bw / 2} y={H + 14} textAnchor="middle">
                {whole(fmt, v)}
              </text>
            </g>
          )
        })}
      </svg>
      <ul className="recap-legend small muted">
        <li>
          <span className="recap-swatch" data-boost="true" aria-hidden="true" />
          {t('recap.adv.legendOn')}
        </li>
        <li>
          <span className="recap-swatch" data-boost="false" aria-hidden="true" />
          {t('recap.adv.legendOff')}
        </li>
        <li>
          <span className="recap-swatch" data-this="true" aria-hidden="true" />
          {t('recap.adv.legendThis')}
        </li>
      </ul>
    </figure>
  )
}

function BoostSection({ check }: { check: RecapBoostCheck }): ReactNode {
  const { t, fmt } = useI18n()
  const chip = chipFor(t, check)
  const fps = (v: number | null): string => (v === null ? '-' : t('recap.fps.value', { n: whole(fmt, v) }))
  return (
    <section className="recap-boost" aria-label={t('recap.boost.title')}>
      <div className="row between">
        <h3 className="recap-h">{t('recap.boost.title')}</h3>
        <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
      </div>
      <p className="recap-p">{boostAnswer(t, check)}</p>
      {check.overall !== 'not-enough' && <p className="small muted recap-p">{t('recap.boost.sizes', { on: check.onSessions, off: check.offSessions })}</p>}
      {!check.thisUsable && <p className="small muted recap-p">{t('recap.boost.thisNotCounted', { minutes: MIN_SESSION_MS / 60_000 })}</p>}
      <Level min="advanced">
        <table className="recap-table small">
          <thead>
            <tr>
              <th scope="col">{t('recap.adv.colMeasure')}</th>
              <th scope="col">{t('recap.adv.colWithout')}</th>
              <th scope="col">{t('recap.adv.colWith')}</th>
              <th scope="col">{t('recap.adv.colVerdict')}</th>
            </tr>
          </thead>
          <tbody>
            {check.metrics.map((m) => (
              <tr key={m.id}>
                <th scope="row">{t(`insights.reg.metric.${m.id}`)}</th>
                <td className="mono">{fps(m.offMedian)}</td>
                <td className="mono">{fps(m.onMedian)}</td>
                <td>{confidenceLabel(m.confidence, t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Level>
      <p className="faint small recap-p">{t('recap.boost.caveat')}</p>
      <Level min="debug">
        <dl className="kv small mono">
          <dt>{t('recap.debug.overall')}</dt>
          <dd>{check.overall}</dd>
          {check.metrics.map((m) => (
            <div key={m.id} style={{ display: 'contents' }}>
              <dt>{m.id}</dt>
              <dd>
                {t('recap.debug.metric', {
                  label: m.id,
                  on: m.onMedian === null ? '-' : fmt.number(m.onMedian, { maximumFractionDigits: 2 }),
                  onN: m.onN,
                  off: m.offMedian === null ? '-' : fmt.number(m.offMedian, { maximumFractionDigits: 2 }),
                  offN: m.offN,
                  p: m.p === null ? '-' : fmt.number(m.p, { maximumFractionDigits: 4 }),
                  confidence: m.confidence
                })}
              </dd>
            </div>
          ))}
        </dl>
      </Level>
    </section>
  )
}

function RecapBody({ recap, sessions }: { recap: Recap; sessions: readonly SessionRecord[] }): ReactNode {
  const { t, fmt } = useI18n()
  const f = recap.fps
  const p = recap.ping
  const ms = (v: number | null): string => (v === null ? '-' : t('recap.adv.msValue', { ms: whole(fmt, v) }))
  const pingHint = p === null ? t('recap.ping.noneHint') : [t('recap.ping.spikes', { count: p.spikes }), t('recap.ping.lost', { loss: fmt.percent(p.lossPercent, p.lossPercent > 0 && p.lossPercent < 1 ? 1 : 0) }), t('recap.ping.to', { target: p.target })].join(' · ')
  return (
    <div className="stack">
      <p className="small muted recap-p">
        <strong className="recap-game">{recap.gameName}</strong> · {t('recap.endedAt', { when: fmt.date(new Date(recap.endedAt), { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
      </p>
      <TileGrid columns={4}>
        <Tile label={t('recap.tile.time')} value={durationText(t, recap.durationMs)} />
        <Tile label={t('recap.tile.fps')} value={f && f.avgFps !== null ? t('recap.fps.value', { n: whole(fmt, f.avgFps) }) : t('recap.fps.none')} hint={f && f.avgFps !== null ? undefined : t('recap.fps.noneHint')} />
        <Tile label={t('recap.tile.low')} value={f === null ? t('recap.fps.none') : f.low1Fps === null ? t('recap.low.none') : t('recap.fps.value', { n: whole(fmt, f.low1Fps) })} />
        <Tile label={t('recap.tile.ping')} value={p && p.avgMs !== null ? t('recap.ping.value', { ms: whole(fmt, p.avgMs) }) : t('recap.ping.none')} hint={pingHint} />
      </TileGrid>
      <RecapSlowdowns recap={recap} /> {/* lagwhy */}
      <RecapBound recap={recap} /> {/* bound */}
      <DlPauseSuggestion recap={recap} /> {/* dlpause */}
      <ObsRecapLines obs={recap.obs} gameId={recap.gameId} sessionId={recap.sessionId} /> {/* obs */}
      <Cs2RecapClips startedAt={recap.startedAt} endedAt={recap.endedAt} /> {/* cs2clips */}
      {recap.boostCheck && <BoostSection check={recap.boostCheck} />}
      <Level min="advanced">
        <SessionChart recap={recap} sessions={sessions} />
        <dl className="kv small">
          <dt>{t('recap.adv.low01')}</dt>
          <dd>{f === null || f.low01Fps === null ? '-' : t('recap.fps.value', { n: whole(fmt, f.low01Fps) })}</dd>
          <dt>{t('recap.adv.frameSpikes')}</dt>
          <dd>{f === null ? '-' : fmt.number(f.spikes)}</dd>
          <dt>{t('recap.adv.longest')}</dt>
          <dd>{f === null || f.maxFrametimeMs === null ? '-' : t('recap.adv.msValue', { ms: fmt.number(f.maxFrametimeMs, { maximumFractionDigits: 1 }) })}</dd>
          {p && (
            <>
              <dt>{t('recap.adv.pingRange')}</dt>
              <dd>{p.minMs === null || p.maxMs === null || p.p95Ms === null ? '-' : t('recap.adv.pingRangeValue', { min: whole(fmt, p.minMs), max: whole(fmt, p.maxMs), p95: whole(fmt, p.p95Ms) })}</dd>
              <dt>{t('recap.adv.jitter')}</dt>
              <dd>{ms(p.jitterMs)}</dd>
              <dt>{t('recap.adv.pingVerdict')}</dt>
              <dd>{t(`network.verdict.${p.verdict}`)}</dd>
            </>
          )}
        </dl>
      </Level>
      <Level min="debug">
        <section aria-label={t('recap.debug.title')}>
          <h3 className="recap-h">{t('recap.debug.title')}</h3>
          <dl className="kv small mono">
            <dt>{t('recap.debug.session')}</dt>
            <dd>{recap.sessionId}</dd>
            <dt>{t('recap.debug.endReason')}</dt>
            <dd>{recap.endReason}{recap.clockWarning ? ' (clockWarning)' : ''}</dd>
            <dt>{t('recap.debug.frames')}</dt>
            <dd>{f === null ? '-' : fmt.number(f.frames)}</dd>
            {p && (
              <>
                <dt>{t('recap.debug.pingTarget')}</dt>
                <dd>{`${p.target} (${p.host}, ${p.method}, ${p.source})`}</dd>
                <dt>{t('recap.debug.pingSamples')}</dt>
                <dd>{t('recap.debug.pingSamplesValue', { sent: p.samples, received: p.received, loss: fmt.percent(p.lossPercent, 2) })}</dd>
                <dt>{t('recap.debug.median')}</dt>
                <dd>{p.medianMs === null ? '-' : fmt.number(p.medianMs, { maximumFractionDigits: 1 })}</dd>
                <dt>{t('recap.debug.threshold')}</dt>
                <dd>{p.spikeThresholdMs === null ? '-' : fmt.number(p.spikeThresholdMs, { maximumFractionDigits: 1 })}</dd>
              </>
            )}
          </dl>
        </section>
      </Level>
    </div>
  )
}

export function RecapCard(): ReactNode {
  const { go, run } = useApp()
  const { t, fmt } = useI18n()
  const { allows } = useLevel()
  const { snapshot, error } = useRecap()
  const { snapshot: sessions } = useSessions()
  const [pick, setPick] = useState<{ gameId: string; sessionId: string } | null>(null)
  const gameSelectId = useId()
  const sessionSelectId = useId()

  const games = useMemo(() => {
    if (!snapshot) return []
    return Object.entries(snapshot.games)
      .map(([id, list]) => ({ id, name: list[0]?.gameName ?? id, newest: list[0]?.endedAt ?? '' }))
      .sort((a, b) => b.newest.localeCompare(a.newest))
  }, [snapshot])

  const advanced = allows('advanced')
  const picked = advanced && pick && snapshot ? (snapshot.games[pick.gameId]?.find((r) => r.sessionId === pick.sessionId) ?? null) : null
  const recap = picked ?? snapshot?.latest ?? null
  const list = recap && snapshot ? (snapshot.games[recap.gameId] ?? []) : []

  return (
    <Card
      searchId="recap.card"
      title={recap ? t('recap.titleGame', { game: recap.gameName }) : t('recap.title')}
      icon={ClipboardList}
      className="recap-card"
      actions={
        <Button size="small" variant="ghost" onClick={() => go('sessions')}>
          {t('recap.seeAll')}
        </Button>
      }
    >
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {snapshot?.loadError && (
          <Notice tone="danger" title={t('recap.brokenTitle')}>
            <p className="recap-p">{snapshot.loadError}</p>
            <div className="btn-row">
              <AsyncButton onRun={() => run(t('recap.keepCopy'), () => invoke('recap:resetBroken'))}>{t('recap.keepCopy')}</AsyncButton>
            </div>
          </Notice>
        )}
        <Level min="advanced">
          {games.length > 0 && recap && (
            <div className="row recap-picks">
              <label htmlFor={gameSelectId} className="small muted">
                {t('recap.adv.pickGame')}
              </label>
              <select
                id={gameSelectId}
                className="input"
                value={recap.gameId}
                onChange={(e) => {
                  const first = snapshot?.games[e.target.value]?.[0]
                  if (first) setPick({ gameId: first.gameId, sessionId: first.sessionId })
                }}
              >
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <label htmlFor={sessionSelectId} className="small muted">
                {t('recap.adv.pickSession')}
              </label>
              <select id={sessionSelectId} className="input" value={recap.sessionId} onChange={(e) => setPick({ gameId: recap.gameId, sessionId: e.target.value })}>
                {list.map((r) => (
                  <option key={r.sessionId} value={r.sessionId}>
                    {`${fmt.date(new Date(r.endedAt), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${durationText(t, r.durationMs)}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Level>
        {recap ? <RecapBody recap={recap} sessions={sessions?.sessions ?? []} /> : <p className="muted small recap-p">{t('recap.empty')}</p>}
        <div className="recap-footer">
          <SettingRow searchId="recap.notify" title={t('recap.notifyTitle')} desc={t('recap.notifyDesc')}>
            <Switch
              checked={snapshot?.settings.notify ?? true}
              disabled={!snapshot || snapshot.loadError !== null}
              label={t('recap.notifyTitle')}
              onChange={(v) => void run(t('recap.notifyRun'), () => invoke('recap:setSettings', { notify: v }))}
            />
          </SettingRow>
          {recap && !recap.dismissed && (
            <div className="btn-row">
              <AsyncButton
                size="small"
                variant="ghost"
                onRun={async () => {
                  await run(t('recap.dismiss'), () => invoke('recap:dismiss', recap.gameId, recap.sessionId), t('recap.dismissed'))
                  setPick(null)
                }}
              >
                {t('recap.dismiss')}
              </AsyncButton>
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
