import { Level } from '../levels'
import { CardGrid, Page, PageHeader, Section, Tile, TileGrid } from '../components/ds' // layout
import { requestSearchTab } from '../search/tabs' // layout
import type { ReactNode } from 'react'
import { Activity, Gamepad2, Gauge, History, Library, LifeBuoy, Rocket, ShieldCheck, SunMedium, TriangleAlert, Wrench } from 'lucide-react' // netfix: LifeBuoy
import { formatDuration } from '../../../shared/sessions-logic'
import { invoke } from '../api'
import { useApp, useNow } from '../state'
import { useNetworkSamples, useSessions } from '../hooks'
import { AsyncButton, Badge, Button, Card, EmptyState, LatencyGraph, Notice, Switch } from '../components/ui'
import { ReadyCard } from '../components/ReadySetup'
import { Term } from '../components/Term'
import { BypassBadge, HelperBadge } from '../components/status'
import { QuickStrip } from '../components/QuickStrip' // quick: the strip
import { ScenesPanel } from '../components/ScenesPanel' // scenes
import { BottleneckLine } from '../components/BottleneckCard' // bottleneck
import { WhatsNewCard } from './updates/WhatsNewCard' // whatsnew
import { RecapCard } from './RecapCard' // recap
import { OldAppCard } from './oldapp/OldAppCard' // oldapp
import { OptimizeCard } from './OptimizeCard' // optimize
import { pretty } from '../format'
import { requestNetfixOpen } from './netfix/netfix-open' // netfix
import { DriverTile } from './driver/DriverCard' // driver
import { useI18n } from '../i18n'
import type { Translate } from '../../../shared/i18n'

/** How long the bypass has run: "1h 05m" / "4m 09s". */
function uptime(t: Translate, startedAt: string | null, now: number): string {
  if (!startedAt) return '-'
  const s = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? t('dashboard.uptimeHours', { h, m: String(m).padStart(2, '0') }) : t('dashboard.uptimeMinutes', { m, s: String(sec).padStart(2, '0') })
}

/** A translated sentence with one marked spot ("\u0001") where an element (a glossary term) goes. */
function around(text: string, node: ReactNode): ReactNode {
  const [before, after = ''] = text.split('\u0001')
  return (
    <>
      {before}
      {node}
      {after}
    </>
  )
}

export function Dashboard(): ReactNode {
  const { data, status, go, run, info } = useApp()
  const { t, fmt } = useI18n()
  const ms = (v: number | null | undefined, digits = 0): string =>
    v === null || v === undefined ? '-' : t('dashboard.ms', { v: fmt.number(v, { minimumFractionDigits: digits, maximumFractionDigits: digits }) })
  const now = useNow()
  const { targets } = useNetworkSamples()
  const b = status.bypass
  const profileName = data.bypassProfiles.find((p) => p.id === b.profileId)?.name
  const firstProfile = data.bypassProfiles[0]
  const { snapshot: sessions } = useSessions()
  const recent = sessions ? [...sessions.sessions].sort((a, c) => Date.parse(c.endedAt) - Date.parse(a.endedAt)).slice(0, 3) : []

  return (
    <Page>
      {/* layout: header, the readiness hero, notices, quick-action tiles, live status, then the rest */}
      <PageHeader title={t('shell.nav.dashboard')} description={t('layout.dash.sub')} />

      <ReadyCard />
      <div className="lyt-stack">
        <OldAppCard /> {/* oldapp: the old Game Control Center left next to Vizor */}
        <WhatsNewCard /> {/* whatsnew: the running version's notes, once */}
        {info.safeMode && (
          <Notice tone="info" title={t('dashboard.safeTitle')}>
            {around(t('dashboard.safeText', { helper: '\u0001' }), <Term id="helper">{t('dashboard.helperTerm')}</Term>)}
          </Notice>
        )}
        {status.lastError && (
          <Notice tone="warn" title={t('dashboard.lastErrorTitle')}>
            {status.lastError}
          </Notice>
        )}
      </div>

      <Section title={t('layout.dash.sec.quick')} sub={t('layout.dash.sec.quickSub')}>
        <TileGrid columns="auto" /* netfix: was 3; layout: auto, so the driver tile joins the row */>
          <Tile label={t('shell.nav.games')} value={data.games.length} icon={Gamepad2} onClick={() => go('games')} />
          <Tile label={t('shell.nav.boost')} value={status.boost.active ? t('dashboard.boost.active') : t('dashboard.boost.idle')} icon={Rocket} active={Boolean(status.boost.active)} onClick={() => go('boost')} />
          <Tile label={t('shell.nav.doctor')} value={t('ui.search.act.doctor')} icon={Wrench} onClick={() => go('doctor')} />
          {/* netfix: begin */}
          <Tile
            label={t('netfix.dashboard.label')}
            value={t('netfix.dashboard.value')}
            icon={LifeBuoy}
            ariaLabel={t('netfix.dashboard.aria')}
            onClick={() => {
              requestNetfixOpen()
              go('network')
            }}
          />
          {/* netfix: end */}
          <DriverTile /> {/* driver: only while a newer graphics driver exists */}
        </TileGrid>
        <OptimizeCard /> {/* optimize: "Optimize my PC" */}
      </Section>

      {/* quick: the strip */}
      <Section min="advanced" title={t('layout.dash.sec.shortcuts')} sub={t('layout.dash.sec.shortcutsSub')}>
        <QuickStrip />
        <ScenesPanel /> {/* scenes */}
      </Section>

      <Section title={t('layout.dash.sec.live')} sub={t('layout.dash.sec.liveSub')}>
        <CardGrid columns={3}>
          <Card searchId="p.play.dashboard.shell.nav.bypass" title={t('shell.nav.bypass')} icon={ShieldCheck} actions={<BypassBadge s={b} />}>
            <div className="stack">
              {b.state === 'running' && (
                <dl className="kv">
                  <dt>{t('dashboard.bypass.profile')}</dt>
                  <dd>{profileName}</dd>
                  <Level min="debug"><dt>PID</dt><dd className="mono">{b.pid}</dd></Level>
                  <dt>{t('dashboard.bypass.uptime')}</dt>
                  <dd className="mono">{uptime(t, b.startedAt, now)}</dd>
                  {b.autoStartedFor && (
                    <>
                      <dt>{t('dashboard.bypass.startedFor')}</dt>
                      <dd>{b.autoStartedFor}</dd>
                    </>
                  )}
                </dl>
              )}
              {b.state === 'external' && (
                <p className="muted small" style={{ margin: 0 }}>
                  {around(t('dashboard.bypass.external', { bypass: '\u0001', pids: b.externalPids.join(', ') }), <Term id="bypass">{t('dashboard.bypassTerm')}</Term>)}
                </p>
              )}
              {(b.state === 'stopped' || b.state === 'error') && (
                <p className="muted small" style={{ margin: 0 }}>
                  {b.message ?? t('dashboard.bypass.off')}
                </p>
              )}
              <div className="btn-row">
                {b.state === 'running' ? (
                  <AsyncButton variant="danger" onRun={() => run(t('dashboard.bypass.stopRun'), () => invoke('bypass:stop'))}>
                    {t('dashboard.bypass.stop')}
                  </AsyncButton>
                ) : (
                  firstProfile && (
                    <AsyncButton
                      variant="primary"
                      disabled={b.state === 'external' || b.state === 'starting' || info.safeMode}
                      onRun={() => run(t('dashboard.bypass.startRun'), () => invoke('bypass:start', firstProfile.id))}
                    >
                      {t('dashboard.bypass.start', { name: firstProfile.name })}
                    </AsyncButton>
                  )
                )}
                <Button variant="ghost" onClick={() => go('bypass')}>
                  {t('dashboard.bypass.profilesLog')}
                </Button>
              </div>
            </div>
          </Card>

          <Card searchId="p.play.dashboard.shell.nav.boost" title={t('shell.nav.boost')} icon={Rocket} actions={status.boost.active ? <Badge tone="ok" live>{t('dashboard.boost.active')}</Badge> : <Badge>{t('dashboard.boost.idle')}</Badge>}>
            <div className="stack">
              {status.boost.active ? (
                <p style={{ margin: 0 }}>{t('dashboard.boost.boosting', { game: status.boost.active.gameName })}</p>
              ) : status.boost.pendingGameId ? (
                <Notice tone="warn" title={t('dashboard.boost.pendingTitle')}>
                  {t('dashboard.boost.pendingText')}
                </Notice>
              ) : (
                <p className="muted small" style={{ margin: 0 }}>
                  {status.boost.last
                    ? status.boost.last.errors.length === 0
                      ? t('dashboard.boost.lastOk', { game: status.boost.last.gameName })
                      : t('dashboard.boost.lastProblems', { game: status.boost.last.gameName, count: status.boost.last.errors.length })
                    : t('dashboard.boost.none')}
                </p>
              )}
              <div className="btn-row">
                {status.boost.active ? (
                  <AsyncButton onRun={() => run(t('dashboard.boost.restoreRun'), () => invoke('boost:restore'), t('dashboard.boost.restored'))}>{t('dashboard.boost.restoreNow')}</AsyncButton>
                ) : (
                  <Button variant={status.boost.pendingGameId ? 'primary' : 'default'} onClick={() => go('boost', status.boost.pendingGameId ?? undefined)}>
                    {status.boost.pendingGameId ? t('dashboard.boost.review') : t('dashboard.boost.setUp')}
                  </Button>
                )}
              </div>
            </div>
          </Card>

          <Card searchId="p.play.dashboard.shell.nav.gamma" min="advanced"
            title={t('shell.nav.gamma')}
            icon={SunMedium}
            actions={
              status.gamma.active !== 'off' ? (
                <Badge tone="ok">{status.gamma.active === 'light' ? t('dashboard.gamma.light') : status.gamma.active === 'strong' ? t('dashboard.gamma.strong') : status.gamma.active}</Badge>
              ) : (
                <Badge>{t('dashboard.gamma.off')}</Badge>
              )
            }
          >
            <div className="stack">
              {status.gamma.error && <Notice tone="danger">{status.gamma.error}</Notice>}
              {status.gamma.restoredOnStartup && <Notice tone="ok">{t('dashboard.gamma.restored')}</Notice>}
              <div className="btn-row">
                {(['off', 'light', 'strong'] as const).map((p) => (
                  <AsyncButton key={p} size="small" variant={status.gamma.active === p ? 'primary' : 'default'} onRun={() => run(t('dashboard.gamma.run'), () => invoke('gamma:apply', p))}>
                    {p === 'off' ? t('dashboard.gamma.off') : p === 'light' ? t('dashboard.gamma.light') : t('dashboard.gamma.strong')}
                  </AsyncButton>
                ))}
              </div>
              <p className="faint small" style={{ margin: 0 }}>
                {t('dashboard.hotkey', { keys: pretty(data.settings.gamma.hotkey) })}
              </p>
            </div>
          </Card>

          <Card searchId="p.play.dashboard.shell.nav.overlay"
            title={t('shell.nav.overlay')}
            icon={Gauge}
            actions={<Switch checked={status.overlay.visible} label={t('dashboard.overlay.show')} onChange={() => void run(t('shell.nav.overlay'), () => invoke('overlay:toggle'))} />}
          >
            <p className="muted small" style={{ margin: 0 }}>
              {(() => {
                const [hotkey, rest = ''] = t('dashboard.overlay.fpsFrom', { keys: pretty(data.settings.overlay.hotkey), fps: '\u0001', source: '\u0002' }).split('\u0001')
                const [middle, after = ''] = rest.split('\u0002')
                return (
                  <>
                    {hotkey}
                    <Term id="fps" />
                    {middle}
                    {status.overlay.fps === 'presentmon' ? <Term id="presentmon" /> : status.overlay.fpsNote}
                    {after}
                  </>
                )
              })()}
            </p>
            {status.hotkeys.overlay && (
              <div style={{ marginTop: 10 }}>
                <Notice tone="warn">{status.hotkeys.overlay}</Notice>
              </div>
            )}
          </Card>

        </CardGrid>
      </Section>

      {/* recap: begin */}
      <Section title={t('layout.dash.sec.recap')} sub={t('layout.dash.sec.recapSub')}>
        <RecapCard />
      </Section>
      {/* recap: end */}

      <Section min="advanced" title={t('layout.dash.sec.activity')} sub={t('layout.dash.sec.activitySub')}>
        <CardGrid columns={2}>
          <Card searchId="p.play.dashboard.shell.nav.network" min="advanced" title={t('shell.nav.network')} icon={Activity} className="span-all" actions={<Button size="small" variant="ghost" onClick={() => go('network')}>{t('common.details')}</Button>}>
            <div className="grid cols-2">
              {targets.slice(0, 2).map((target) => (
                <div key={target.id} className="stack tight">
                  <div className="row between">
                    <span className="small muted">{target.label}</span>
                    <span className="mono small">
                      {ms(target.stats.last)} <span className="faint">{t('dashboard.network.jitterLoss', { jitter: ms(target.stats.jitter, 1), loss: fmt.percent(target.stats.lossPercent) })}</span>
                    </span>
                  </div>
                  <LatencyGraph samples={target.samples} label={t('dashboard.network.latency', { target: target.label })} height={70} />
                </div>
              ))}
            </div>
          </Card>

          <Card min="advanced" searchId="p.play.dashboard.dashboard.games.title" title={t('dashboard.games.title')} icon={Gamepad2} className="span-all">
            {status.runningGames.length === 0 ? (
              <EmptyState
                icon={Library}
                title={data.games.length === 0 ? t('dashboard.games.noneYet') : t('dashboard.games.noneRunning')}
                action={
                  data.games.length === 0 ? (
                    <Button variant="primary" onClick={() => go('library')}>
                      {t('dashboard.games.add')}
                    </Button>
                  ) : undefined
                }
              >
                {data.games.length === 0 ? t('dashboard.games.addText') : t('dashboard.games.noneOf', { count: data.games.length })}
              </EmptyState>
            ) : (
              <div className="list">
                {status.runningGames.map((g) => (
                  <div key={g.gameId} className="list-item" style={{ cursor: 'default' }}>
                    <Gamepad2 size={18} aria-hidden="true" />
                    <div className="grow">
                      <div className="title">{g.name}</div>
                      <Level min="debug"><div className="sub mono">
                        {g.weak ? t('dashboard.games.pidsWeak', { exe: g.exe, pids: g.pids.join(', ') }) : t('dashboard.games.pids', { exe: g.exe, pids: g.pids.join(', ') })}
                      </div></Level>
                    </div>
                    <Badge tone="ok" live>
                      {t('dashboard.games.running')}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card searchId="p.play.dashboard.dashboard.helper.title" min="advanced" title={t('dashboard.helper.title')} icon={Wrench} actions={<HelperBadge h={status.helper} />}>
            <p className="muted small" style={{ margin: 0 }}>
              {status.helper.state === 'not-installed' ? t('dashboard.helper.needed') : (status.helper.message ?? t('dashboard.helper.fixed'))}
            </p>
            {status.helper.state === 'not-installed' && (
              <div className="btn-row" style={{ marginTop: 12 }}>
                <Button
                  variant="primary"
                  icon={TriangleAlert}
                  onClick={() => {
                    requestSearchTab('settings', 'general') // layout: the helper is in Settings › General
                    go('settings')
                  }}
                >
                  {t('dashboard.helper.setUp')}
                </Button>
              </div>
            )}
          </Card>

          <Card searchId="p.play.dashboard.dashboard.sessions.title" min="advanced"
            title={t('dashboard.sessions.title')}
            icon={History}
            className="span-all"
            actions={
              <Button size="small" variant="ghost" onClick={() => go('sessions')}>
                {t('dashboard.sessions.all')}
              </Button>
            }
          >
            {recent.length === 0 ? (
              <EmptyState title={t('dashboard.sessions.noneTitle')}>{t('dashboard.sessions.noneText')}</EmptyState>
            ) : (
              <div className="list">
                {/* bottleneck: begin */}
                <BottleneckLine session={recent[0] ?? null} />
                {/* bottleneck: end */}
                {recent.map((s) => (
                  <div key={s.id} className="list-item" style={{ cursor: 'default' }}>
                    <History size={18} aria-hidden="true" />
                    <div className="grow">
                      <div className="title">{s.gameName}</div>
                      <div className="sub">{fmt.date(new Date(s.endedAt), { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                    </div>
                    <span className="mono small">{formatDuration(s.durationMs)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </CardGrid>
      </Section>
    </Page>
  )
}
