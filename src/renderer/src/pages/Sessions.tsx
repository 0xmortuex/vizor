import { Level } from '../levels'
import { sessionsOverview } from '../../../shared/sessions-overview'
import { CardGrid, HelpLine, More, Page, PageHeader, PageHero, SubNavViews } from '../components/ds' // phealth
import { requestSearchTab } from '../search/tabs' // phealth
import { useEffect, useMemo, useState, type ReactNode } from 'react' // lagwhy: useEffect
import { BarChart3, ChevronDown, ChevronRight, Clock, Gauge, Lightbulb, ListChecks, Timer } from 'lucide-react' // phealth: group icons
import { appliedParts, appliedShort, durationText, filterSessions, gameTotals, longestSession, type SessionFilter } from '../../../shared/sessions-logic'
import type { SessionRecord } from '../../../shared/sessions'
import type { VramNote } from '../../../shared/vram' // vram
import type { PadDrop, PadDropNote } from '../../../shared/paddrop' // paddrop
import type { VerifyAction } from '../../../shared/launch' // verify
import { errorMessage } from '../errors' // verify
import { leakStreak, restartHours, type LeakNote } from '../../../shared/leak' // leak
import { SummaryBlock } from '../components/SessionSummary' // extras
// bottleneck: begin
import { BottleneckBody } from '../components/BottleneckCard'
// bottleneck: end
import { LagIncidentList } from '../components/LagIncidents' // lag
import { LagSettingsCard } from '../components/LagPanels' // lag
// blackbox: begin
import { BlackBoxTimeline } from '../components/BlackBoxTimeline'
import { requestDoctorHistory } from '../restore-nav'
import { onSessionFocus, takeSessionFocus } from '../session-nav' // lagwhy; crash: onSessionFocus
// blackbox: end
import { ThrottleBody } from '../components/ThrottleCard' // throttle
import { RunCardShare } from '../components/RunCardShare' // runcard
import { RunCardsPanel } from '../components/RunCardsPanel' // runcard
import { PlayDiary } from '../components/PlayDiary' // diary
import { WhatChanged } from '../components/WhatChanged' // regress
import { CulpritLeaderboard } from '../components/CulpritLeaderboard' // leaderboard
import { DriverVerdictCard } from '../components/DriverVerdictCard' // driververdict
import { TempTrendCard } from '../components/TempTrendCard' // temptrend
import { invoke } from '../api'
import { useLagLive, useSessions } from '../hooks'
import { useApp, useNow } from '../state'
import { AsyncButton, Badge, Button, Card, EmptyState, Field, Modal, Notice, Spinner } from '../components/ui'
import { useI18n } from '../i18n'
import './Sessions.css'
import { WeeklyRecapCard } from './WeeklyRecapCard' // weekly
import { causeAdvice, causeText, crashCause, crashDetails } from '../../../shared/crash' // crash
import { missingText, runtimeName, runtimesOf, unknownDlls, type StartFailInfo } from '../../../shared/startfail' // startfail
import { gameUpdateNote, type GameUpdateNote } from '../../../shared/gameupdate' // gameupdate

const DAY = 24 * 60 * 60 * 1000

type Period = 'all' | '7' | '30'

const HAS = ['bypass', 'boost', 'gamma', 'crosshair', 'overlay'] as const

function whenIn(locale: string, iso: string): string {
  return new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

const RESTORE_TONE = { clean: 'ok', recovered: 'warn', problems: 'danger' } as const

function RestoreBadge({ s }: { s: SessionRecord }): ReactNode {
  const t = useI18n().t
  return <Badge tone={RESTORE_TONE[s.restore]}>{t(`sessions.restore.${s.restore}`)}</Badge>
}

/** A translated sentence with one value shown in the monospace font (a file path). */
function monoPart(text: string, part: string): ReactNode {
  const i = text.indexOf(part)
  if (part === '' || i < 0) return text
  return (
    <>
      {text.slice(0, i)}
      <span className="mono">{part}</span>
      {text.slice(i + part.length)}
    </>
  )
}

// vram: begin
/** "Graphics memory was full for 12 min (7.9 of 8 GB)." and, under it, the stutter sentence (only when it matched) and the advice. */
function VramRow({ note }: { note: VramNote }): ReactNode {
  const { t, fmt } = useI18n()
  const gb = (n: number): string => fmt.number(n / 2 ** 30, { maximumFractionDigits: 1 })
  const min = fmt.number(Math.max(1, Math.round(note.fullMs / 60_000)))
  const stutter = note.stutterRatio === null ? '' : `${t('sessions.vram.stutter', { ratio: fmt.number(note.stutterRatio, { maximumFractionDigits: 0 }) })} `
  return (
    <section className="sessions-gap" aria-label={t('sessions.vram.chip')}>
      <p style={{ margin: 0 }}>{t('sessions.vram.full', { min, used: gb(note.peakBytes), total: gb(note.totalBytes) })}</p>
      <p className="muted small" style={{ margin: '2px 0 0' }}>
        {stutter}
        {t('sessions.vram.advice')}
      </p>
    </section>
  )
}
// vram: end

// paddrop: begin
/** More drops than this: the first ones are shown, the rest folds behind "5 more". */
const PAD_LINES = 3

/** "Controller 1 disconnected at 21:14, back after 3 s.", one line per drop. */
function PadDropRow({ note }: { note: PadDropNote }): ReactNode {
  const { t, fmt } = useI18n()
  const line = (d: PadDrop): ReactNode => (
    <p key={`${d.slot}-${d.at}`} style={{ margin: 0 }}>
      {t('sessions.paddrop.line', { n: d.slot + 1, time: fmt.time(d.at, { hour: 'numeric', minute: '2-digit' }), sec: fmt.number(Math.max(1, Math.round(d.backMs / 1000))) })}
    </p>
  )
  const rest = note.drops.slice(PAD_LINES)
  return (
    <section className="sessions-gap" aria-label={t('sessions.paddrop.chip', { count: note.drops.length })}>
      {note.drops.slice(0, PAD_LINES).map(line)}
      {rest.length > 0 && <More label={t('sessions.paddrop.more', { count: rest.length })}>{rest.map(line)}</More>}
    </section>
  )
}
// paddrop: end

// leak: begin
/** "Its memory grew 1.8 GB per hour (RAM 3.1 → 8.8 GB)." and, under it, the stutter sentence (only when it matched), the restart tip and the streak (on the newest of a streak only). */
function LeakRow({ note, streak }: { note: LeakNote; streak: number | null }): ReactNode {
  const { t, fmt } = useI18n()
  const gb = (n: number): string => fmt.number(n / 2 ** 30, { maximumFractionDigits: 1 })
  const grew = { rate: gb(note.ratePerHour), from: gb(note.fromBytes), to: gb(note.toBytes) }
  const tips = [
    note.stutterAfterH === null ? null : t('sessions.leak.stutter', { hours: fmt.number(note.stutterAfterH) }),
    t('sessions.leak.restart', { count: restartHours(note.ratePerHour) }),
    streak === null ? null : t('sessions.leak.streak', { count: streak })
  ]
  return (
    <section className="sessions-gap" aria-label={t('sessions.leak.chip')}>
      <p style={{ margin: 0 }}>{note.kind === 'ram' ? t('sessions.leak.grewRam', grew) : t('sessions.leak.grewVram', grew)}</p>
      <p className="muted small" style={{ margin: '2px 0 0' }}>
        {tips.filter((x) => x !== null).join(' ')}
      </p>
    </section>
  )
}
// leak: end

// startfail: begin
/** Under the row of a game that did not start: what is missing, and Microsoft's installer for each known package. */
function StartFailRow({ info }: { info: StartFailInfo }): ReactNode {
  const { t } = useI18n()
  const { run } = useApp()
  const runtimes = runtimesOf(info)
  const unknown = unknownDlls(info)
  return (
    <div className="sessions-startfail">
      <div>
        <div className="small">{t('sessions.startfail.missing', { what: missingText(t, info) })}</div>
        {unknown.length > 0 && <div className="muted small">{t('sessions.startfail.unknown', { files: unknown.join(', ') })}</div>}
      </div>
      {runtimes.map((r) => (
        <span key={r} title={t('sessions.startfail.installTitle')}>
          <AsyncButton size="small" variant="primary" onRun={() => run(t('sessions.startfail.installRun'), () => invoke('sessions:installRuntime', r, info.bits), t('sessions.startfail.opened'))}>
            {runtimes.length === 1 ? t('sessions.startfail.install') : t('sessions.startfail.installWhat', { name: runtimeName(t, r, info.bits) })}
          </AsyncButton>
        </span>
      ))}
    </div>
  )
}
// startfail: end

function Detail({ s, onShare, openIncidentId = null, streak = null, update = null }: { s: SessionRecord; onShare: (s: SessionRecord) => void; openIncidentId?: string | null; streak?: number | null; update?: GameUpdateNote | null }): ReactNode { // lagwhy: openIncidentId; leak: streak; gameupdate: update
  const { t, locale, fmt } = useI18n() // gameupdate: fmt
  const when = (iso: string): string => whenIn(locale, iso)
  const parts = appliedParts(t, s.applied)
  const { run } = useApp() // crash
  const cause = s.crash ? crashCause(s.crash.module, s.exe) : null // crash
  // verify: begin (main decides: a repeat in the game's own files, and a launcher with a repair Vizor can open)
  const [verify, setVerify] = useState<VerifyAction | null>(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const ownCrash = cause?.kind === 'game'
  useEffect(() => {
    if (!ownCrash) return
    let cancelled = false
    invoke('sessions:verifyTarget', s.id).then(
      (v) => {
        if (cancelled) return
        setVerify(v)
        setVerifyError(null)
      },
      (err: unknown) => {
        if (!cancelled) setVerifyError(errorMessage(err))
      }
    )
    return () => {
      cancelled = true
    }
  }, [s.id, ownCrash])
  // verify: end
  return (
    <div className="sessions-detail">
      {/* crash: begin (what Windows recorded; plain cause, one line of advice, the facts to copy) */}
      {s.crash && cause && (
        <Notice tone="danger" title={t('sessions.crash.failedIn', { module: s.crash.module })}>
          <p style={{ margin: 0 }}>
            {cause.kind === 'other' ? '' : `${causeText(t, cause)}. `}
            {causeAdvice(t, cause, s.crash.newDriver)}
          </p>
          {s.crash.code && <p className="muted mono" style={{ margin: '4px 0 0' }}>{t('sessions.crash.code', { code: s.crash.code })}</p>}
          <div className="btn-row" style={{ marginTop: 8 }}>
            <AsyncButton size="small" onRun={() => run(t('sessions.crash.copyRun'), () => invoke('crosshair:copy', crashDetails(t, s, s.crash as NonNullable<typeof s.crash>)), t('sessions.crash.copied'))}>
              {t('sessions.crash.copy')}
            </AsyncButton>
            {/* verify: begin */}
            {verify && (
              <AsyncButton size="small" variant="primary" onRun={() => run(t('sessions.verify.run'), () => invoke('sessions:verifyFiles', s.id), verify.mode === 'verify' ? t('sessions.verify.opened', { launcher: verify.launcher }) : t('sessions.verify.hintLibrary', { launcher: verify.launcher }))}>
                {t('sessions.verify.button')}
              </AsyncButton>
            )}
            {/* verify: end */}
          </div>
          {/* verify: begin */}
          {verify && <p className="muted small" style={{ margin: '4px 0 0' }}>{t(verify.mode === 'verify' ? 'sessions.verify.hintVerify' : 'sessions.verify.hintLibrary', { launcher: verify.launcher })}</p>}
          {verifyError && <p className="small" role="alert" style={{ margin: '4px 0 0' }}>{verifyError}</p>}
          {/* verify: end */}
        </Notice>
      )}
      {/* crash: end */}
      {/* gameupdate: begin */}
      {update && (
        <Notice tone="warn">
          {t('sessions.gameupdate.note', { date: fmt.date(Date.parse(update.updatedAt), { dateStyle: 'medium' }) })}
          {update.ranFine && ` ${t('sessions.gameupdate.ranFine')}`}
        </Notice>
      )}
      {/* gameupdate: end */}
      <dl className="kv">
        <dt>{t('sessions.started')}</dt>
        <dd>{when(s.startedAt)}</dd>
        <dt>{t('sessions.ended')}</dt>
        <dd>
          {when(s.endedAt)}
          {s.endReason === 'app-quit' && ` ${t('sessions.endedAppQuit')}`}
          {s.endReason === 'recovered' && ` ${t('sessions.endedRecovered')}`}
        </dd>
        <dt>{t('sessions.program')}</dt>
        <dd className="mono">{s.exe}</dd>
        <dt>{t('sessions.whatWasOn')}</dt>
        <dd>{parts.length === 0 ? t('sessions.nothingAppliedLong') : parts.join(', ')}</dd>
      </dl>
      <SummaryBlock summary={s.summary} /> {/* extras */}
      {s.vram && <VramRow note={s.vram} />} {/* vram */}
      {s.leak && <LeakRow note={s.leak} streak={streak} />} {/* leak */}
      {s.padDrops && <PadDropRow note={s.padDrops} />} {/* paddrop */}
      {/* bottleneck: begin */}
      <section className="sessions-gap" aria-label={t('sessions.whyLimited')}>
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{t('sessions.whyLimited')}</h3>
        <BottleneckBody session={s} />
      </section>
      {/* bottleneck: end */}
      <LagIncidentList incidents={s.incidents} sessionId={s.id} openId={openIncidentId} /> {/* lagwhy: openId */} {/* lag (flight: sessionId for export and the neighbourhood) */}
      {/* throttle: begin */}
      <section className="sessions-gap" aria-label={t('sessions.throttling')} id={`sess-throttle-${s.id}`} /* lagwhy: id */>
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{t('sessions.throttling')}</h3>
        <ThrottleBody session={s} />
      </section>
      {/* throttle: end */}
      {/* runcard: begin */}
      <div className="btn-row sessions-gap">
        <Button onClick={() => onShare(s)}>{t('sessions.shareRun')}</Button>
      </div>
      {/* runcard: end */}
      {s.clockWarning && (
        <Notice tone="warn" title={t('sessions.clockTitle')}>
          {t('sessions.clockBody')}
        </Notice>
      )}
      {s.problems.length > 0 && (
        <Notice tone="danger" title={t('sessions.notPutBack')}>
          <ul className="sessions-list">
            {s.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}
      {s.notes.length > 0 && (
        <ul className="sessions-list muted small">
          {s.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function SessionsPage(): ReactNode {
  const { t, locale, fmt } = useI18n() // clips: fmt
  const when = (iso: string): string => whenIn(locale, iso)
  const { run, go } = useApp() // blackbox: go
  const now = useNow(30000)
  const { snapshot, error, setSnapshot } = useSessions()
  const { live: lagLive } = useLagLive() // lag
  const [gameId, setGameId] = useState('')
  const [period, setPeriod] = useState<Period>('all')
  const [restore, setRestore] = useState<NonNullable<SessionFilter['restore']>>('all')
  const [has, setHas] = useState<'' | NonNullable<SessionFilter['has']>>('')
  const [open, setOpen] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [exported, setExported] = useState<string | null>(null)
  // blackbox: begin (the Timeline links to a session row through its ref)
  const [linkProblem, setLinkProblem] = useState<string | null>(null)
  const showSession = (id: string): void => {
    if (!snapshot?.sessions.some((x) => x.id === id)) {
      setLinkProblem(t('sessions.linkGone'))
      return
    }
    setLinkProblem(null)
    setGameId('')
    setPeriod('all')
    setRestore('all')
    setHas('')
    setOpen(id)
    requestSearchTab('sessions', 'history') // phealth: the list is in the History group
    window.setTimeout(() => document.getElementById(`sess-${id}`)?.scrollIntoView({ block: 'center' }), 50)
  }
  // blackbox: end
  // lagwhy: begin (the game recap's Details link: open that session, and its incident or throttle section)
  const [focusIncident, setFocusIncident] = useState<string | null>(null)
  useEffect(() => {
    if (!snapshot) return
    const apply = (): void => {
      const f = takeSessionFocus()
      if (!f) return
      showSession(f.sessionId)
      setFocusIncident(f.incidentId)
      const target = f.incidentId !== null ? `lag-inc-${f.incidentId}` : f.section === 'throttle' ? `sess-throttle-${f.sessionId}` : null
      if (target !== null) window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ block: 'center' }), 120)
    }
    apply()
    return onSessionFocus(apply) // crash: a request made while this page is open (a crash notification's click)
    // showSession is recreated each render; the request is one-shot, so only the snapshot matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot])
  // lagwhy: end
  const [sharingSession, setSharingSession] = useState<SessionRecord | null>(null) // runcard

  const sessions = snapshot?.sessions
  const totals = useMemo(() => gameTotals(sessions ?? [], now), [sessions, now])
  const longest = useMemo(() => longestSession(sessions ?? []), [sessions])
  const updates = useMemo(() => new Map((sessions ?? []).map((s) => [s.id, gameUpdateNote(sessions ?? [], s)])), [sessions]) // gameupdate
  const shown = useMemo(() => {
    const filter: SessionFilter = {
      gameId: gameId || null,
      since: period === 'all' ? null : now - Number(period) * DAY,
      restore,
      has: has || null
    }
    return filterSessions(sessions ?? [], filter)
  }, [sessions, gameId, period, restore, has, now])
  const shownMs = shown.reduce((sum, s) => sum + s.durationMs, 0)

  if (error) {
    return (
      <Page>
        <PageHeader title={t('sessions.title')} />
        <Notice tone="danger" title={t('sessions.loadError')}>
          {error}
        </Notice>
      </Page>
    )
  }
  if (!snapshot) {
    return (
      <Page>
        <PageHeader title={t('sessions.title')} />
        <Spinner label={t('common.loading')} />
      </Page>
    )
  }

  const filtered = gameId !== '' || period !== 'all' || restore !== 'all' || has !== ''

  return (
    <Page>
      <PageHeader
        title={t('sessions.title')}
        description={t('phealth.sess.sub')}
        actions={
          <>
            <AsyncButton
              disabled={snapshot.sessions.length === 0}
              onRun={async () => {
                const path = await run(t('sessions.exportRun'), () => invoke('sessions:export'))
                if (path) setExported(path)
              }}
            >
              {t('sessions.exportCsv')}
            </AsyncButton>
            <Button variant="danger" disabled={snapshot.sessions.length === 0} onClick={() => setConfirmClear(true)}>
              {t('sessions.clearHistory')}
            </Button>
          </>
        }
      />

      {snapshot.loadError && (
        <Notice tone="danger" title={t('sessions.brokenTitle')}>
          {snapshot.loadError}
          <div className="btn-row" style={{ marginTop: 10 }}>
            <AsyncButton onRun={() => run(t('sessions.historyRun'), async () => setSnapshot(await invoke('sessions:resetBroken')), t('sessions.freshDone'))}>
              {t('sessions.keepCopy')}
            </AsyncButton>
          </div>
        </Notice>
      )}

      {exported && (
        <Notice tone="ok" title={t('sessions.saved')}>
          {monoPart(t('sessions.savedBody', { path: exported }), exported)}
        </Notice>
      )}

      {/* phealth: begin (hero = this week's play time and what is running now) */}
      <PageHero
        label={t('phealth.sess.heroLabel')}
        tone={snapshot.active.length > 0 ? 'ok' : 'accent'}
        icon={Timer}
        eyebrow={t('phealth.sess.eyebrow')}
        title={durationText(t, sessionsOverview(totals).weekMs)}
        status={sessionsOverview(totals).topGame && <Badge tone="accent">{sessionsOverview(totals).topGame?.name}</Badge>}
      >
        {snapshot.active.length > 0 && (
          <div data-search-id="p.devices.sessions.sessions.playingNow">
            <strong>{t('sessions.playingNow')}</strong>
            <ul className="sessions-list">
              {snapshot.active.map((a) => (
                <li key={a.id}>
                  {t('sessions.playingLine', { game: a.gameName, when: when(a.startedAt), dur: durationText(t, now - Date.parse(a.startedAt)) })}
                  {appliedParts(t, a.applied).length > 0 && <span className="muted"> - {appliedParts(t, a.applied).join(', ')}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </PageHero>
      {/* phealth: end */}
      <WeeklyRecapCard dashboard={false} /> {/* weekly: last week's recap, all week */}

      {/* phealth: begin (the rest in groups behind a sub-navigation) */}
      <SubNavViews
        page="sessions"
        label={t('phealth.sess.nav')}
        initial="overview"
        views={[
          {
            id: 'overview',
            label: t('phealth.sess.view.overview'),
            sub: t('phealth.sess.view.overviewSub'),
            icon: BarChart3,
            content: (
              <div className="lyt-stack">
                <CardGrid columns={2}>
                  <Card searchId="p.devices.sessions.sessions.timePerGame" title={t('sessions.timePerGame')}>
                    {totals.length === 0 ? (
                      <p className="muted small" style={{ margin: 0 }}>
                        {t('sessions.nothingYet')}
                      </p>
                    ) : (
                      <table className="table sessions-table">
                        <thead>
                          <tr>
                            <th scope="col">{t('sessions.colGame')}</th>
                            <th scope="col">{t('sessions.colWeek')}</th>
                            <th scope="col">{t('sessions.colMonth')}</th>
                            <th scope="col">{t('sessions.colLongest')}</th>
                            <th scope="col">{t('sessions.colSessions')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {totals.map((g) => (
                            <tr key={g.gameId}>
                              <th scope="row">{g.gameName}</th>
                              <td>{durationText(t, g.weekMs)}</td>
                              <td>{durationText(t, g.monthMs)}</td>
                              <td>{durationText(t, g.longestMs)}</td>
                              <td>{g.sessions}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    <div className="faint small" style={{ margin: '10px 0 0' }}>
                      <HelpLine text={t('sessions.weekNote', { max: snapshot.max })} title={t('sessions.timePerGame')} />
                    </div>
                  </Card>

                  <Card searchId="p.devices.sessions.sessions.longestTitle" min="advanced" title={t('sessions.longestTitle')}>
                    {longest ? (
                      <div className="stack tight">
                        <div className="sessions-big">{durationText(t, longest.durationMs)}</div>
                        <div>
                          {longest.gameName} <span className="muted">{t('sessions.longestOn', { when: when(longest.startedAt) })}</span>
                        </div>
                        <div className="muted small">{t('sessions.inHistory', { n: snapshot.sessions.length })}</div>
                      </div>
                    ) : (
                      <p className="muted small" style={{ margin: 0 }}>
                        {t('sessions.noSession')}
                      </p>
                    )}
                  </Card>
                </CardGrid>
                <PlayDiary sessions={snapshot.sessions} /> {/* diary */}
              </div>
            )
          },
          {
            id: 'history',
            label: t('phealth.sess.view.history'),
            sub: t('phealth.sess.view.historySub'),
            icon: ListChecks,
            content: (
              <Card searchId="p.devices.sessions.sessions.historyTitle" title={t('sessions.historyTitle')}>
                <div className="sessions-filters">
                  <Field searchId="p.devices.sessions.sessions.filterGame" label={t('sessions.filterGame')} htmlFor="sess-game">
                    <select id="sess-game" className="input" value={gameId} onChange={(e) => setGameId(e.target.value)}>
                      <option value="">{t('sessions.allGames')}</option>
                      {totals.map((g) => (
                        <option key={g.gameId} value={g.gameId}>
                          {g.gameName}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field searchId="p.devices.sessions.sessions.filterWhen" label={t('sessions.filterWhen')} htmlFor="sess-period">
                    <select id="sess-period" className="input" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                      <option value="all">{t('sessions.everything')}</option>
                      <option value="7">{t('sessions.last7')}</option>
                      <option value="30">{t('sessions.last30')}</option>
                    </select>
                  </Field>
                  <Field searchId="p.devices.sessions.sessions.filterRestore" label={t('sessions.filterRestore')} htmlFor="sess-restore">
                    <select id="sess-restore" className="input" value={restore} onChange={(e) => setRestore(e.target.value as typeof restore)}>
                      <option value="all">{t('sessions.any')}</option>
                      <option value="clean">{t('sessions.restore.clean')}</option>
                      <option value="problems">{t('sessions.problemsOrRecovered')}</option>
                    </select>
                  </Field>
                  <Field searchId="p.devices.sessions.sessions.whatWasOn" label={t('sessions.whatWasOn')} htmlFor="sess-has">
                    <select id="sess-has" className="input" value={has} onChange={(e) => setHas(e.target.value as typeof has)}>
                      <option value="">{t('sessions.anything')}</option>
                      {HAS.map((h) => (
                        <option key={h} value={h}>
                          {t(`sessions.has.${h}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <p className="muted small" role="status">
                  {t('sessions.countLine', { shown: shown.length, total: snapshot.sessions.length, dur: durationText(t, shownMs) })}
                  {filtered && (
                    <>
                      {' '}
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => {
                          setGameId('')
                          setPeriod('all')
                          setRestore('all')
                          setHas('')
                        }}
                      >
                        {t('sessions.clearFilters')}
                      </button>
                    </>
                  )}
                </p>

                {shown.length === 0 ? (
                  snapshot.sessions.length === 0 ? (
                    <EmptyState title={t('sessions.emptyTitle')}>{t('sessions.emptyBody')}</EmptyState>
                  ) : (
                    <p className="muted small" style={{ margin: 0 }}>
                      {t('sessions.noMatch')}
                    </p>
                  )
                ) : (
                  <ul className="sessions-rows">
                    {shown.map((s) => {
                      const expanded = open === s.id
                      const parts = appliedParts(t, s.applied)
                      return (
                        <li key={s.id} id={`sess-${s.id}`} className="sessions-row">
                          <button type="button" className="sessions-row-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : s.id)}>
                            {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                            <span className="sessions-game">
                              {s.gameName}
                              {s.startFail && <> <Badge tone="warn">{t('sessions.startfail.chip')}</Badge></>} {/* startfail: beside the name, as in the mockup */}
                              {s.clips && <> <Badge tone="warn">{t('sessions.clips.chip')}</Badge></>} {/* clips: beside the name, as in the mockup */}
                            </span>
                            <span className="sessions-when muted small">{when(s.startedAt)}</span>
                            <span className="sessions-dur mono">{durationText(t, s.durationMs)}</span>
                            <span className="sessions-on muted small">{parts.length === 0 ? t('sessions.nothingApplied') : appliedShort(t, s.applied).join(', ')}</span>
                            <span className="sessions-chips">
                            {s.crash && <Badge tone="danger">{t('sessions.crash.chip')}</Badge>} {/* crash */}
                            {updates.get(s.id) && <Badge tone="warn">{t('sessions.gameupdate.chip')}</Badge>} {/* gameupdate */}
                            {s.incidents && s.incidents.length > 0 && <Badge tone="warn">{t('sessions.lagEvents', { count: s.incidents.length })}</Badge>} {/* lag */}
                            {s.vram && <Badge tone="warn">{t('sessions.vram.chip')}</Badge>} {/* vram */}
                            {s.leak && <Badge tone="warn">{t('sessions.leak.chip')}</Badge>} {/* leak */}
                            {s.padDrops && <Badge tone="warn">{t('sessions.paddrop.chip', { count: s.padDrops.drops.length })}</Badge>} {/* paddrop */}
                            {s.warmup && <span title={t('sessions.warmup.chipTitle')}><Badge>{t('sessions.warmup.chip')}</Badge></span>} {/* warmup */}
                            <RestoreBadge s={s} />
                            </span>
                          </button>
                          {s.startFail && <StartFailRow info={s.startFail} />} {/* startfail */}
                          {s.clips && <div className="sessions-clips muted small">{t('sessions.clips.used', { pct: fmt.number(s.clips.cpuPct) })}</div>} {/* clips */}
                          {expanded && <Detail s={s} onShare={setSharingSession} openIncidentId={focusIncident} streak={leakStreak(snapshot.sessions, s.id)} update={updates.get(s.id) ?? null} />} {/* lagwhy: openIncidentId; leak: streak */}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Card>
            )
          },
          {
            id: 'insights',
            label: t('phealth.sess.view.insights'),
            sub: t('phealth.sess.view.insightsSub'),
            icon: Lightbulb,
            content: (
              <div className="lyt-stack">
                <CulpritLeaderboard sessions={snapshot.sessions} /> {/* leaderboard */}
                <DriverVerdictCard sessions={snapshot.sessions} /> {/* driververdict: Driver B */}
                <TempTrendCard refreshKey={`${snapshot.sessions.length}:${snapshot.active.length}`} /> {/* temptrend: Temp B */}
                {totals.length > 0 && <WhatChanged games={totals.map((g) => ({ id: g.gameId, name: g.gameName }))} initialGameId={gameId} refreshKey={`${snapshot.sessions.length}:${snapshot.active.length}`} />} {/* regress */}
                <Level min="advanced"><RunCardsPanel sessions={snapshot.sessions} /></Level> {/* runcard */}
              </div>
            )
          },
          {
            id: 'timeline',
            label: t('phealth.sess.view.timeline'),
            sub: t('phealth.sess.view.timelineSub'),
            icon: Clock,
            content: (
              <div className="lyt-stack">
                {linkProblem && (
                  <Notice tone="warn" title={t('sessions.notFound')}>
                    {linkProblem}
                  </Notice>
                )}
                <BlackBoxTimeline
                  refreshKey={`${snapshot.sessions.length}:${snapshot.active.length}`}
                  onOpenSession={showSession}
                  onOpenJournal={() => {
                    requestDoctorHistory()
                    go('doctor')
                  }}
                />
              </div>
            )
          },
          {
            id: 'lag',
            label: t('phealth.sess.view.lag'),
            sub: t('phealth.sess.view.lagSub'),
            icon: Gauge,
            min: 'advanced',
            content: <LagSettingsCard settings={snapshot.lag} live={lagLive} incidentCount={snapshot.sessions.reduce((n, s) => n + (s.incidents?.length ?? 0), 0)} /> // lag
          }
        ]}
      />
      {/* phealth: end */}
      {sharingSession && <RunCardShare session={sharingSession} onClose={() => setSharingSession(null)} />} {/* runcard */}

      {confirmClear && (
        <Modal
          title={t('sessions.confirmTitle')}
          onClose={() => setConfirmClear(false)}
          footer={
            <>
              <Button onClick={() => setConfirmClear(false)}>{t('sessions.keepIt')}</Button>
              <AsyncButton
                variant="danger"
                onRun={() =>
                  run(t('sessions.clearHistory'), async () => {
                    setSnapshot(await invoke('sessions:clear'))
                    setConfirmClear(false)
                    setOpen(null)
                  })
                }
              >
                {t('sessions.deleteN', { n: snapshot.sessions.length })}
              </AsyncButton>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            {t('sessions.confirmBody', { n: snapshot.sessions.length })}
          </p>
        </Modal>
      )}
    </Page>
  )
}
