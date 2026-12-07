/**
 * "What slowed you down" inside the game recap card (lagwhy). Basic: one line and "See why". Advanced:
 * the ranked moments, each with a Details link to the session on the Sessions page. Debug: the raw
 * evidence and timestamps. The moments come from recap.json (src/shared/recap-slowdowns.ts); nothing
 * here measures or guesses anything.
 */
import { useId, useState, type ReactNode } from 'react'
import type { Recap } from '../../../shared/recap'
import { hintText, momentHints, momentSentence, slowdownSummary, whenText, type RecapSlowdowns, type SlowdownMoment } from '../../../shared/recap-slowdowns'
import { useI18n } from '../i18n'
import { Level, useLevel } from '../levels'
import { useApp } from '../state'
import { requestSessionFocus } from '../session-nav'
import { StatusChip } from './ds'
import { Button } from './ui'

function chipOf(t: ReturnType<typeof useI18n>['t'], s: RecapSlowdowns): { tone: 'ok' | 'warn' | 'info'; text: string } {
  if (s.status === 'smooth') return { tone: 'ok', text: t('recap.chip.smooth') }
  if (s.status === 'some') return { tone: 'warn', text: t('recap.chip.moments', { count: s.total }) }
  return { tone: 'info', text: t('recap.chip.noData') }
}

function MomentItem({ recap, m }: { recap: Recap; m: SlowdownMoment }): ReactNode {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const { go } = useApp()
  const hints = momentHints(i18n, m)
  const num = (v: number | null): string => (v === null ? '-' : fmt.number(v, { maximumFractionDigits: 1 }))
  return (
    <li className="recap-slow-item">
      <div className="recap-slow-row">
        <p className="recap-p">{momentSentence(i18n, m)}</p>
        <Button
          size="small"
          variant="ghost"
          aria-label={t('recap.slow.detailsAria', { when: whenText(i18n, m.at) })}
          onClick={() => {
            requestSessionFocus({ sessionId: recap.sessionId, incidentId: m.incidentId, section: m.kind === 'throttle' ? 'throttle' : null })
            go('sessions')
          }}
        >
          {t('recap.slow.details')}
        </Button>
      </div>
      {hints.length > 0 && (
        <ul className="recap-slow-hints small muted">
          {hints.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      )}
      <Level min="debug">
        <dl className="kv small mono recap-slow-debug" aria-label={t('recap.slow.debug.title')}>
          <dt>{m.kind}</dt>
          <dd>{`${m.at ?? '-'} · ${t('recap.slow.debug.source', { source: m.source })} · ${t('recap.slow.debug.impact', { impact: num(m.impact) })}`}</dd>
          <dt>{m.incidentId ?? '-'}</dt>
          <dd>{t('recap.slow.debug.values', { value: num(m.value), normal: num(m.normal), seconds: m.seconds })}</dd>
          <dt>{m.cause.type}</dt>
          <dd>{JSON.stringify(m.cause)}</dd>
          {m.evidence.map((e, i) => (
            <div key={i} style={{ display: 'contents' }}>
              <dt>{t('recap.slow.debug.title')}</dt>
              <dd>{e}</dd>
            </div>
          ))}
        </dl>
      </Level>
    </li>
  )
}

export function RecapSlowdowns({ recap }: { recap: Recap }): ReactNode {
  const i18n = useI18n()
  const { t } = i18n
  const { allows } = useLevel()
  const [open, setOpen] = useState(false)
  const headId = useId()
  const listId = useId()
  const s = recap.slowdowns
  if (!s) {
    return (
      <Level min="advanced">
        <p className="small muted recap-p">{t('recap.slow.older')}</p>
      </Level>
    )
  }
  const advanced = allows('advanced')
  const chip = chipOf(t, s)
  const hasMore = s.moments.length > 0 || s.status === 'no-data'
  const showList = advanced ? s.moments.length > 0 || s.hints.length > 0 : hasMore && open
  // Advanced shows the list itself, so the one-line summary is only repeated when there is no list.
  const showSummary = !advanced || s.status !== 'some'
  const footHints = s.status === 'no-data' ? s.hints : advanced ? s.hints : []
  return (
    <section className="recap-slow" aria-labelledby={headId}>
      <div className="row between">
        <h3 id={headId} className="recap-h">
          {t('recap.slow.title')}
        </h3>
        <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
      </div>
      {showSummary && <p className="recap-p">{slowdownSummary(i18n, s)}</p>}
      {!advanced && hasMore && (
        <div className="btn-row">
          <Button size="small" variant="ghost" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            {open ? t('recap.slow.hideWhy') : t('recap.slow.seeWhy')}
          </Button>
        </div>
      )}
      {showList && (
        <div id={listId} className="stack">
          {s.moments.length > 0 && (
            <ol className="recap-slow-list" aria-label={t('recap.slow.listAria')}>
              {s.moments.map((m, i) => (
                <MomentItem key={`${m.incidentId ?? m.kind}-${i}`} recap={recap} m={m} />
              ))}
            </ol>
          )}
          {s.total > s.moments.length && <p className="small muted recap-p">{t('recap.slow.more', { count: s.total - s.moments.length })}</p>}
          {footHints.length > 0 && (
            <div>
              <p className="small recap-p">
                <strong>{t('recap.slow.notRecorded')}</strong>
              </p>
              <ul className="recap-slow-hints small muted">
                {footHints.map((h) => (
                  <li key={h}>{hintText(t, h)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <Level min="debug">
        <p className="small mono muted recap-p">
          {t('recap.slow.debug.recorded', {
            frames: String(s.recorded.frames),
            lag: String(s.recorded.lagDetective),
            ping: String(s.recorded.ping),
            blackBox: String(s.recorded.blackBox),
            throttle: String(s.recorded.throttle)
          })}
        </p>
      </Level>
    </section>
  )
}
