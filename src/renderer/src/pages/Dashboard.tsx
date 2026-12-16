import { CardGrid, Fold, Page, PageHeader, Rows, Section, SettingRow } from '../components/ds' // layout; planc: rows and the fold
import type { ReactNode } from 'react'
import { Activity, Gamepad2, Gauge, History, LifeBuoy, Rocket, ShieldCheck, SunMedium } from 'lucide-react' // netfix: LifeBuoy
import { formatDuration } from '../../../shared/sessions-logic'
import { invoke } from '../api'
import { useApp, useNow } from '../state'
import { useNetworkSamples, useSessions } from '../hooks'
import { AsyncButton, Button, Card, EmptyState, LatencyGraph, Notice, Segmented, Switch } from '../components/ui'
import { ReadyCard } from '../components/ReadySetup'
import { Term } from '../components/Term'
import { QuickStrip } from '../components/QuickStrip' // quick: the strip
import { ScenesPanel } from '../components/ScenesPanel' // scenes
import { BottleneckLine } from '../components/BottleneckCard' // bottleneck
import { WhatsNewCard } from './updates/WhatsNewCard' // whatsnew
import { RecapCard } from './RecapCard' // recap
import { WeeklyRecapCard } from './WeeklyRecapCard' // weekly
import { OldAppCard } from './oldapp/OldAppCard' // oldapp
import { OptimizeRow } from './OptimizeCard' // optimize
import { pretty } from '../format'
import { requestNetfixOpen } from './netfix/netfix-open' // netfix
import { DriverRow } from './driver/DriverCard' // driver
import { useI18n } from '../i18n'
import type { Translate } from '../../../shared/i18n'

/** How many games Home lists; the rest are one click away on the Games page. */
const HOME_GAMES = 5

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

/** planc step 2: Home is option C's rows: the readiness ring, your games, what runs now, quick actions, then the rest. */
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
  // the running games first, then the rest in the library's order
  const running = new Set(status.runningGames.map((g) => g.gameId))
  const games = [...data.games].sort((a, c) => Number(running.has(c.id)) - Number(running.has(a.id))).slice(0, HOME_GAMES)

  const bypassDesc: ReactNode =
    b.state === 'running'
      ? `${t('dashboard.bypass.profile')}: ${profileName ?? '-'} · ${uptime(t, b.startedAt, now)}${b.autoStartedFor ? ` · ${t('dashboard.bypass.startedFor')} ${b.autoStartedFor}` : ''}`
      : b.state === 'external'
        ? around(t('dashboard.bypass.external', { bypass: '\u0001', pids: b.externalPids.join(', ') }), <Term id="bypass">{t('dashboard.bypassTerm')}</Term>)
        : b.state === 'stopped' || b.state === 'error'
          ? (b.message ?? t('dashboard.bypass.off'))
          : t(`common.bypass.${b.state}`)

  const boostDesc = status.boost.active
    ? t('dashboard.boost.boosting', { game: status.boost.active.gameName })
    : status.boost.pendingGameId
      ? t('dashboard.boost.pendingText')
      : status.boost.last
        ? status.boost.last.errors.length === 0
          ? t('dashboard.boost.lastOk', { game: status.boost.last.gameName })
          : t('dashboard.boost.lastProblems', { game: status.boost.last.gameName, count: status.boost.last.errors.length })
        : t('dashboard.boost.none')

  const overlayDesc = ((): ReactNode => {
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
  })()

  return (
    <Page>
      <PageHeader title={t('shell.nav.dashboard')} description={t('layout.dash.sub')} />

      <ReadyCard />
      <div className="lyt-stack">
        <WeeklyRecapCard dashboard /> {/* weekly: from Monday until "Got it" */}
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

      {/* planc: your games, running ones first; each opens its own page */}
      <Section
        title={t('layout.dash.sec.games')}
        sub={t('layout.dash.sec.gamesSub')}
        searchId="p.play.dashboard.dashboard.games.title"
        actions={
          data.games.length > HOME_GAMES && (
            <Button size="small" variant="ghost" onClick={() => go('games')}>
              {t('layout.dash.game.all', { count: data.games.length })}
            </Button>
          )
        }
      >
        <Card>
          <Rows>
            {games.length === 0 ? (
              <SettingRow icon={Gamepad2} tint="play" title={t('dashboard.games.noneYet')} help={t('dashboard.games.addText')}>
                <Button variant="primary" onClick={() => go('library')}>
                  {t('dashboard.games.add')}
                </Button>
              </SettingRow>
            ) : (
              games.map((g) => (
                <SettingRow
                  key={g.id}
                  icon={Gamepad2}
                  tint="play"
                  title={g.name}
                  desc={running.has(g.id) ? (status.boost.active?.gameId === g.id ? t('layout.dash.game.boosted') : t('dashboard.games.running')) : t('layout.dash.game.notRunning')}
                >
                  <Button onClick={() => go('games', g.id)}>{t('layout.dash.game.open')}</Button>
                </SettingRow>
              ))
            )}
          </Rows>
        </Card>
      </Section>

      {/* planc: what runs right now, with the same buttons the cards had */}
      <Section title={t('layout.dash.sec.live')} sub={t('layout.dash.sec.liveSub')}>
        <Card>
          <Rows>
            <SettingRow searchId="p.play.dashboard.shell.nav.bypass" icon={ShieldCheck} tint="performance" title={t('shell.nav.bypass')} desc={bypassDesc} tone={b.state === 'error' ? 'danger' : undefined}>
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
            </SettingRow>
            <SettingRow searchId="p.play.dashboard.shell.nav.boost" icon={Rocket} tint="performance" title={t('shell.nav.boost')} desc={boostDesc} tone={status.boost.pendingGameId && !status.boost.active ? 'warn' : undefined}>
              {status.boost.active ? (
                <AsyncButton onRun={() => run(t('dashboard.boost.restoreRun'), () => invoke('boost:restore'), t('dashboard.boost.restored'))}>{t('dashboard.boost.restoreNow')}</AsyncButton>
              ) : (
                <Button variant={status.boost.pendingGameId ? 'primary' : 'default'} onClick={() => go('boost', status.boost.pendingGameId ?? undefined)}>
                  {status.boost.pendingGameId ? t('dashboard.boost.review') : t('dashboard.boost.setUp')}
                </Button>
              )}
            </SettingRow>
            <SettingRow
              searchId="p.play.dashboard.shell.nav.overlay"
              icon={Gauge}
              tint="display"
              title={t('shell.nav.overlay')}
              desc={overlayDesc}
              tone={status.hotkeys.overlay ? 'warn' : undefined}
              extra={status.hotkeys.overlay && <Notice tone="warn">{status.hotkeys.overlay}</Notice>}
            >
              <Switch checked={status.overlay.visible} label={t('dashboard.overlay.show')} onChange={() => void run(t('shell.nav.overlay'), () => invoke('overlay:toggle'))} />
            </SettingRow>
          </Rows>
        </Card>
      </Section>

      {/* planc: quick actions as rows; the rare ones in the fold */}
      <Section title={t('layout.dash.sec.quick')} sub={t('layout.dash.sec.quickSub')}>
        <Card>
          <Rows>
            <OptimizeRow /> {/* optimize: "Optimize my PC" */}
            {/* netfix: begin */}
            <SettingRow icon={LifeBuoy} tint="performance" title={t('netfix.dashboard.value')} desc={t('netfix.dashboard.aria')}>
              <Button
                onClick={() => {
                  requestNetfixOpen()
                  go('network')
                }}
              >
                {t('layout.dash.game.open')}
              </Button>
            </SettingRow>
            {/* netfix: end */}
            <DriverRow /> {/* driver: only while a newer graphics driver exists */}
          </Rows>
        </Card>
        <Fold id="dashboard.quick">
          <SettingRow
            searchId="p.play.dashboard.shell.nav.gamma"
            min="advanced"
            icon={SunMedium}
            tint="display"
            title={t('shell.nav.gamma')}
            desc={t('dashboard.hotkey', { keys: pretty(data.settings.gamma.hotkey) })}
            tone={status.gamma.error ? 'danger' : undefined}
            extra={
              (status.gamma.error || status.gamma.restoredOnStartup) && (
                <>
                  {status.gamma.error && <Notice tone="danger">{status.gamma.error}</Notice>}
                  {status.gamma.restoredOnStartup && <Notice tone="ok">{t('dashboard.gamma.restored')}</Notice>}
                </>
              )
            }
          >
            <Segmented
              label={t('shell.nav.gamma')}
              value={status.gamma.active}
              onChange={(p) => void run(t('dashboard.gamma.run'), () => invoke('gamma:apply', p))}
              options={(['off', 'light', 'strong'] as const).map((p) => ({ value: p, label: t(`dashboard.gamma.${p}`) }))}
            />
          </SettingRow>
        </Fold>
      </Section>

      {/* quick: the strip */}
      <Section min="advanced" title={t('layout.dash.sec.shortcuts')} sub={t('layout.dash.sec.shortcutsSub')}>
        <QuickStrip />
        <ScenesPanel /> {/* scenes */}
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
