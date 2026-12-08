/**
 * bound: "What limited your FPS" and the stutter score inside the game recap card. Basic: the verdict,
 * the timeline strip with the share of each state, the score and how it compares. Advanced: the score's
 * parts, its definition and a sparkline of the last sessions. Debug: the stored seconds and strip.
 * Everything comes from recap.json (src/shared/bound-recap.ts); nothing here measures anything.
 */
import { useId, type ReactNode } from 'react'
import type { Recap } from '../../../../shared/recap'
import { boundShares, boundVerdict, type RecapBound } from '../../../../shared/bound-recap'
import { BOUND_STATES, type BoundState } from '../../../../shared/bound'
import type { Translate } from '../../../../shared/i18n'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import './bound.css'

const CODE_STATE: Record<string, BoundState | 'none'> = { c: 'cpu', g: 'gpu', b: 'balanced', f: 'cap', '-': 'none' }

/** Consecutive equal buckets of the strip, as [state, first bucket, bucket count]. */
function runsOf(strip: string): Array<[BoundState | 'none', number, number]> {
  const out: Array<[BoundState | 'none', number, number]> = []
  for (let i = 0; i < strip.length; i++) {
    const s = CODE_STATE[strip[i] as string] ?? 'none'
    const last = out[out.length - 1]
    if (last && last[0] === s) last[2]++
    else out.push([s, i, 1])
  }
  return out
}

function stateLabel(t: Translate, s: BoundState | 'none'): string {
  return s === 'none' ? t('bound.recap.noReading') : t(`bound.state.${s}`)
}

function Strip({ b, durationMs }: { b: RecapBound; durationMs: number }): ReactNode {
  const { t, fmt } = useI18n()
  const shares = boundShares(b)
  if (b.strip.length === 0 || shares === null) return null
  const W = 600
  const H = 18
  const n = b.strip.length
  const minutes = durationMs / 60_000
  const summary = BOUND_STATES.map((s) => t('bound.recap.share', { state: t(`bound.state.${s}`), percent: fmt.percent(shares[s]) })).join(', ')
  return (
    <div className="bound-strip-wrap">
      <svg className="bound-strip" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('bound.recap.stripAria', { summary })}>
        {runsOf(b.strip).map(([s, from, count]) => {
          const x = (from / n) * W
          const w = (count / n) * W
          return (
            <rect key={from} className="bound-seg" data-state={s} x={x} y={0} width={Math.max(1, w)} height={H}>
              <title>{t('bound.recap.runTitle', { state: stateLabel(t, s), from: fmt.number(Math.round((from / n) * minutes)), to: fmt.number(Math.round(((from + count) / n) * minutes)) })}</title>
            </rect>
          )
        })}
      </svg>
      <ul className="bound-legend small">
        {BOUND_STATES.filter((s) => b.seconds[s] > 0).map((s) => (
          <li key={s}>
            <span className="bound-swatch" data-state={s} aria-hidden="true" />
            {t('bound.recap.share', { state: t(`bound.state.${s}`), percent: fmt.percent(shares[s]) })}
          </li>
        ))}
        {b.seconds.none > 0 && (
          <li>
            <span className="bound-swatch" data-state="none" aria-hidden="true" />
            {t('bound.recap.noReading')}
          </li>
        )}
      </ul>
    </div>
  )
}

function compareText(t: Translate, b: RecapBound): string | null {
  const c = b.compare
  if (b.stutter === null || c === null) return null
  if (c.of === 0) return t('bound.recap.stutter.first')
  if (c.of === 1) return c.smootherThan === 1 ? t('bound.recap.stutter.compareOneBetter') : t('bound.recap.stutter.compareOneNot')
  return t('bound.recap.stutter.compare', { n: c.smootherThan, of: c.of })
}

/** The previous scores and this one, 0..100 on a fixed scale; this session is the last, marked point. */
function Sparkline({ b }: { b: RecapBound }): ReactNode {
  const { t, fmt } = useI18n()
  const titleId = useId()
  if (b.stutter === null || b.compare === null || b.compare.scores.length === 0) return null
  const points = [...b.compare.scores, b.stutter.score]
  const W = 160
  const H = 40
  const pad = 5
  const x = (i: number): number => pad + (i / (points.length - 1)) * (W - 2 * pad)
  const y = (v: number): number => pad + (1 - v / 100) * (H - 2 * pad)
  const last = points.length - 1
  return (
    <figure className="bound-spark" aria-labelledby={titleId}>
      <figcaption id={titleId} className="small muted">
        {t('bound.recap.spark.title')}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={t('bound.recap.spark.aria', { list: b.compare.scores.map((s) => fmt.number(s)).join(', '), score: fmt.number(b.stutter.score) })}>
        <line className="bound-spark-base" x1={pad} x2={W - pad} y1={y(50)} y2={y(50)} />
        <polyline className="bound-spark-line" points={points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        {points.map((v, i) => (
          <circle key={i} className={i === last ? 'bound-spark-this' : 'bound-spark-dot'} cx={x(i)} cy={y(v)} r={i === last ? 4 : 2.5}>
            <title>{i === last ? `${t('bound.recap.spark.this')}: ${fmt.number(v)}` : fmt.number(v)}</title>
          </circle>
        ))}
      </svg>
    </figure>
  )
}

export function RecapBound({ recap }: { recap: Recap }): ReactNode {
  const { t, fmt } = useI18n()
  const b = recap.bound
  if (!b) return null
  const verdict = boundVerdict(b)
  const compare = compareText(t, b)
  return (
    <section className="bound-recap" data-search-id="bound.recap" aria-label={t('bound.recap.title')}>
      <h3 className="recap-h">{t('bound.recap.title')}</h3>
      <p className="recap-p">{t(`bound.recap.verdict.${verdict}`)}</p>
      <Strip b={b} durationMs={recap.durationMs} />
      <div className="bound-stutter">
        <h3 className="recap-h">{t('bound.recap.stutter.title')}</h3>
        {b.stutter !== null ? (
          <div className="bound-stutter-row">
            <div className="bound-score">{t('bound.recap.stutter.value', { score: fmt.number(b.stutter.score) })}</div>
            <div className="stack tight">
              {compare && <p className="recap-p">{compare}</p>}
              <Level min="advanced">
                <p className="recap-p small muted">{t('bound.recap.stutter.detail', { perMin: fmt.number(b.stutter.perMin, { maximumFractionDigits: 1 }), ratio: fmt.percent(Math.round(b.stutter.lowRatio * 100)) })}</p>
              </Level>
            </div>
            <Level min="advanced">
              <Sparkline b={b} />
            </Level>
          </div>
        ) : (
          <p className="recap-p small muted">{t(`bound.recap.stutter.missing.${b.stutterMissing ?? 'no-frames'}`)}</p>
        )}
        <Level min="advanced">
          <p className="recap-p small faint">{t('bound.recap.stutter.how')}</p>
        </Level>
      </div>
      <Level min="debug">
        <p className="recap-p small muted mono">
          {t('bound.recap.debug', { cpu: b.seconds.cpu, gpu: b.seconds.gpu, balanced: b.seconds.balanced, cap: b.seconds.cap, none: b.seconds.none, gpuBusy: b.gpuBusy, strip: b.strip })}
        </p>
      </Level>
    </section>
  )
}
