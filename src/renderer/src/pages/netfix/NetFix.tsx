/**
 * "Fix my connection": asks what is not working, runs the read-only netfix:check, shows each step's
 * result and offers the ONE fix for the cause found. The fix only calls what already exists (the
 * bypass start, the Roblox preset, the admin helper setup, the DNS benchmark + the DNS switch, the
 * Zapret install card) and only when the person presses it; then it tests again.
 * Basic: the button and plain results. Advanced: per-step hosts and a per-host table. Debug: raw probes.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { LifeBuoy, RefreshCw, Wrench } from 'lucide-react'
import {
  diagnoseNetfix,
  netfixFixed,
  pickFastestDns,
  NETFIX_KINDS,
  type NetfixBypassContext,
  type NetfixDiagnosis,
  type NetfixDnsProbe,
  type NetfixFix,
  type NetfixKind,
  type NetfixProbeReport,
  type NetfixStep,
  type NetfixTarget
} from '../../../../shared/netfix'
import type { AppData } from '../../../../shared/schemas'
import type { AppStatus } from '../../../../shared/types'
import { invoke } from '../../api'
import { AsyncButton, Button, Card, Notice, Spinner } from '../../components/ui'
import { HelpLine, PageHero, StatusChip } from '../../components/ds' // pplay: HelpLine, PageHero
import { DependencyCard } from '../../components/DependencyCard'
import { Level } from '../../levels'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { msText } from '../network-logic'
import { onNetfixOpen, takeNetfixOpen } from './netfix-open'
import './netfix.css'

interface Checked {
  target: NetfixTarget
  report: NetfixProbeReport
  diag: NetfixDiagnosis
}

/** Time winws needs after it started before traffic goes through it. */
const BYPASS_SETTLE_MS = 1500

const STEP_TONE = { pass: 'ok', fail: 'danger', skip: 'off' } as const
const CAUSE_TONE: Record<NetfixDiagnosis['cause'], 'ok' | 'info' | 'warn' | 'danger'> = {
  none: 'ok',
  servers: 'info',
  'dns-everywhere': 'info',
  'bypass-busy': 'info',
  offline: 'danger',
  dns: 'warn',
  dpi: 'warn',
  'bypass-not-helping': 'warn'
}

function bypassContext(data: AppData, status: AppStatus, zapretMissing: boolean, target: NetfixTarget): NetfixBypassContext {
  return {
    state: status.bypass.state,
    profileId: status.bypass.profileId,
    zapretMissing,
    helperMissing: status.helper.state === 'not-installed',
    profiles: data.bypassProfiles.map((p) => p.id),
    gameProfileId: target.kind === 'game' ? (data.games.find((g) => g.id === target.gameId)?.bypassProfileId ?? null) : null
  }
}

export function NetFixCard(): ReactNode {
  const { data, status, info, run, go } = useApp()
  const i18n = useI18n()
  const { t } = i18n
  // The fix changes the bypass state and the profiles; the re-test must see the new ones, not this render's.
  const latest = useRef({ data, status })
  latest.current = { data, status }
  const cardRef = useRef<HTMLDivElement>(null)

  const [asking, setAsking] = useState(false)
  const [gameChoice, setGameChoice] = useState(false)
  const [gameId, setGameId] = useState<string>(data.games[0]?.id ?? '')
  const [checking, setChecking] = useState<NetfixTarget | null>(null)
  const [checked, setChecked] = useState<Checked | null>(null)
  const [after, setAfter] = useState<'fixed' | 'same' | 'other' | null>(null)
  /** What the last fix did, when it has something to say (the DNS it switched to). */
  const [fixNote, setFixNote] = useState<string | null>(null)

  const openQuestion = useCallback(() => {
    setAsking(true)
    setGameChoice(false)
    cardRef.current?.scrollIntoView({ block: 'start' })
  }, [])
  useEffect(() => {
    if (takeNetfixOpen()) openQuestion()
    return onNetfixOpen(() => {
      if (takeNetfixOpen()) openQuestion()
    })
  }, [openQuestion])

  /** "Everything" names the services behind the cause (Discord / Roblox), or all three when nothing failed. */
  const nameOf = (c: Checked): string => {
    if (c.target.kind === 'discord') return t('netfix.choice.discord')
    if (c.target.kind === 'roblox') return t('netfix.choice.roblox')
    if (c.target.kind === 'game') return c.report.gameName ?? t('netfix.choice.game')
    const label = { discord: t('netfix.choice.discord'), roblox: t('netfix.choice.roblox'), steam: t('netfix.name.steam'), game: t('netfix.choice.game') }
    const services = [...new Set(c.report.hosts.filter((h) => c.diag.causeHosts.includes(h.host)).map((h) => label[h.service]))]
    return services.length === 0 ? t('netfix.name.everything') : services.join(' / ')
  }

  const targetName = (target: NetfixTarget): string =>
    target.kind === 'game' ? (data.games.find((g) => g.id === target.gameId)?.name ?? t('netfix.choice.game')) : target.kind === 'everything' ? t('netfix.name.everything') : t(`netfix.choice.${target.kind}`)

  /** Probe, then decide with the bypass state as it is now. Errors become a toast (run). */
  const check = async (target: NetfixTarget): Promise<Checked | undefined> => {
    setChecking(target)
    try {
      return await run(t('netfix.card.title'), async () => {
        const [report, overview] = await Promise.all([invoke('netfix:check', target), invoke('zapret:overview')])
        const zapretMissing = overview.bundle.settingsPointsHere && overview.bundle.record === null
        const { data: d, status: s } = latest.current
        return { target, report, diag: diagnoseNetfix(report, bypassContext(d, s, zapretMissing, target)) }
      })
    } finally {
      setChecking(null)
    }
  }

  const start = async (target: NetfixTarget): Promise<void> => {
    setAsking(false)
    setAfter(null)
    setFixNote(null)
    const c = await check(target)
    if (c) setChecked(c)
  }

  const retest = async (before: NetfixDiagnosis | null): Promise<void> => {
    if (!checked) return
    const c = await check(checked.target)
    if (!c) return
    setChecked(c)
    setAfter(before === null ? null : netfixFixed(before, c.diag))
  }

  /** Runs the one fix through the existing IPC calls, then tests again. */
  const applyFix = async (fix: NetfixFix): Promise<void> => {
    if (!checked) return
    const before = checked.diag
    const done = await run(
      t('netfix.fix.running'),
      async () => {
        switch (fix.kind) {
          case 'dns': {
            const best = pickFastestDns(await invoke('netq:dnsBench'))
            if (best === null) throw new Error(t('netfix.fix.noDns'))
            const adapters = await invoke('network:dns')
            if (adapters.length === 0) throw new Error(t('netfix.fix.noAdapters'))
            for (const a of adapters) await invoke('network:setDns', a.interfaceIndex, best.presetId)
            return t('netfix.fix.dnsDone', { preset: best.label })
          }
          case 'install-helper':
            await invoke('helper:install')
            return null
          case 'start-bypass':
            // Asked now, not when the button was drawn: "Try again" comes here after the profile was added.
            if (fix.addRoblox && !(await invoke('data:get')).bypassProfiles.some((p) => p.id === fix.profileId)) await invoke('bypass:addRobloxPreset')
            if (fix.stopFirst) await invoke('bypass:stop')
            await invoke('bypass:start', fix.profileId)
            await new Promise((r) => setTimeout(r, BYPASS_SETTLE_MS))
            return null
          case 'open-bypass':
          case 'install-zapret':
          case 'none':
            throw new Error(`The fix "${fix.kind}" has no action to run.`)
        }
      }
    )
    if (done === undefined) return
    setFixNote(done)
    await retest(before)
  }

  const fixButton = (fix: NetfixFix): ReactNode => {
    const blocked = info.safeMode
    const title = blocked ? t('netfix.fix.safe') : undefined
    switch (fix.kind) {
      case 'none':
        return null
      case 'open-bypass':
        return (
          <Button variant="primary" onClick={() => go('bypass')}>
            {t('netfix.fix.openBypass')}
          </Button>
        )
      case 'install-zapret':
        return null
      case 'dns':
      case 'install-helper':
      case 'start-bypass': {
        const profile = fix.kind === 'start-bypass' ? (data.bypassProfiles.find((p) => p.id === fix.profileId)?.name ?? fix.profileId) : ''
        const label =
          fix.kind === 'dns'
            ? t('netfix.fix.dns')
            : fix.kind === 'install-helper'
              ? t('netfix.fix.installHelper')
              : fix.addRoblox
                ? t('netfix.fix.addRoblox')
                : fix.stopFirst
                  ? t('netfix.fix.switch', { profile })
                  : t('netfix.fix.start', { profile })
        return (
          <AsyncButton variant="primary" icon={Wrench} disabled={blocked || checking !== null} title={title} onRun={() => applyFix(fix)}>
            {label}
          </AsyncButton>
        )
      }
    }
  }

  return (
    <div ref={cardRef} className="netfix">
      {/* pplay: the Network page's hero; the start button on the right, the question and the results under the line */}
      <PageHero
        searchId="netfix"
        label={t('netfix.card.title')}
        icon={LifeBuoy}
        title={t('netfix.card.title')}
        actions={
          !asking && checking === null && checked === null ? (
            <Button variant="primary" icon={LifeBuoy} onClick={openQuestion}>
              {t('netfix.card.start')}
            </Button>
          ) : undefined
        }
      >
        <div className="stack netfix-body">
          <div className="netfix-intro">
            <HelpLine text={t('netfix.card.intro')} title={t('netfix.card.title')} />
          </div>
          {info.safeMode && <p className="small netfix-safe">{t('netfix.card.safe')}</p>}

          {asking && checking === null && (
            <fieldset className="netfix-question">
              <legend>{t('netfix.card.question')}</legend>
              <div className="btn-row" role="group" aria-label={t('netfix.card.choiceAria')}>
                {NETFIX_KINDS.map((k: NetfixKind) => (
                  <Button
                    key={k}
                    variant={k === 'game' && gameChoice ? 'primary' : 'default'}
                    aria-pressed={k === 'game' ? gameChoice : undefined}
                    onClick={() => (k === 'game' ? setGameChoice(true) : void start({ kind: k }))}
                  >
                    {t(`netfix.choice.${k}`)}
                  </Button>
                ))}
                <Button variant="ghost" onClick={() => setAsking(false)}>
                  {t('netfix.card.cancel')}
                </Button>
              </div>
              {gameChoice &&
                (data.games.length === 0 ? (
                  <p className="small" role="status" style={{ margin: 0 }}>
                    {t('netfix.card.noGames')}
                  </p>
                ) : (
                  <div className="btn-row">
                    <label className="small" htmlFor="netfix-game">
                      {t('netfix.card.pickGame')}
                    </label>
                    <select id="netfix-game" className="input" value={gameId} onChange={(e) => setGameId(e.target.value)}>
                      {data.games.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    <Button variant="primary" disabled={gameId === ''} onClick={() => void start({ kind: 'game', gameId })}>
                      {t('netfix.card.check')}
                    </Button>
                  </div>
                ))}
            </fieldset>
          )}

          {checking !== null && (
            <div className="row" role="status">
              <Spinner /> <span className="muted">{t('netfix.card.checking', { name: targetName(checking) })}</span>
            </div>
          )}

          {checked !== null && checking === null && (
            <Results checked={checked} name={nameOf(checked)} after={after} note={fixNote} fix={fixButton(checked.diag.fix)} />
          )}

          {checked !== null && (
            <div className="btn-row">
              <AsyncButton icon={RefreshCw} disabled={checking !== null} onRun={() => retest(null)}>
                {t('netfix.card.again')}
              </AsyncButton>
              <Button variant="ghost" disabled={checking !== null} onClick={openQuestion}>
                {t('netfix.card.other')}
              </Button>
            </div>
          )}
        </div>
      </PageHero>
      {checked !== null && checking === null && checked.diag.fix.kind === 'install-zapret' && (
        <div className="stack netfix-zapret">
          <Notice tone="warn">{t('netfix.fix.installZapret')}</Notice>
          <DependencyCard id="zapret" />
        </div>
      )}
      {checked !== null && checking === null && <Details report={checked.report} />}
    </div>
  )
}

function Results({ checked, name, after, note, fix }: { checked: Checked; name: string; after: 'fixed' | 'same' | 'other' | null; note: string | null; fix: ReactNode }): ReactNode {
  const { t } = useI18n()
  const { diag, report } = checked
  return (
    <div className="stack">
      {note !== null && after !== null && (
        <p className="small" role="status" style={{ margin: 0 }}>
          {note}
        </p>
      )}
      {after !== null && (
        <Notice tone={after === 'fixed' ? 'ok' : 'warn'} title={t(`netfix.after.${after}.title`, { name })}>
          {t(`netfix.after.${after}.text`)}
        </Notice>
      )}
      {!(after === 'fixed') && (
        <Notice tone={CAUSE_TONE[diag.cause]} title={t(`netfix.cause.${diag.cause}.title`, { name })}>
          {t(`netfix.cause.${diag.cause}.text`, { name })}
        </Notice>
      )}
      {fix !== null && <div className="btn-row">{fix}</div>}
      {report.usedStandIn && report.gameName !== null && <p className="faint small" style={{ margin: 0 }}>{t('netfix.card.standIn', { game: report.gameName })}</p>}
      <ol className="netfix-steps" aria-label={t('netfix.card.stepsAria')}>
        {diag.steps.map((s) => (
          <StepRow key={s.id} step={s} />
        ))}
      </ol>
    </div>
  )
}

function StepRow({ step }: { step: NetfixStep }): ReactNode {
  const { t } = useI18n()
  return (
    <li className="netfix-step" data-status={step.status}>
      <StatusChip tone={STEP_TONE[step.status]}>{t(`netfix.status.${step.status}`)}</StatusChip>
      <div className="grow">
        <div className="netfix-step-title">{t(`netfix.step.${step.id}`)}</div>
        <div className="small muted">{t(`netfix.result.${step.result}`)}</div>
        {step.hosts.length > 0 && (
          <Level min="advanced">
            <div className="faint small mono">{step.hosts.join(', ')}</div>
          </Level>
        )}
      </div>
    </li>
  )
}

function Details({ report }: { report: NetfixProbeReport }): ReactNode {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const failed = t('netfix.adv.failed')
  const dnsCell = (d: NetfixDnsProbe | null): string => (d === null ? t('netfix.adv.none') : d.ok ? `${d.addresses.join(', ')} (${msText(d.ms, i18n)})` : failed)
  const httpsText = (h: { ok: boolean; status: number | null; ms: number | null } | null): string =>
    h === null ? t('netfix.adv.none') : h.status !== null ? `${h.status} (${msText(h.ms, i18n)})` : failed
  return (
    <>
      <Level min="advanced">
        <Card title={t('netfix.adv.title')}>
          <div className="stack">
            <p className="small" style={{ margin: 0 }}>
              {t('netfix.adv.internet', {
                host: `${report.internet.tcp.host}:${report.internet.tcp.port}`,
                tcp: report.internet.tcp.ms === null ? failed : msText(report.internet.tcp.ms, i18n),
                https: httpsText(report.internet.https)
              })}
            </p>
            <table className="table" aria-label={t('netfix.adv.tableAria')}>
              <thead>
                <tr>
                  <th>{t('netfix.adv.colHost')}</th>
                  <th>{t('netfix.adv.colDns')}</th>
                  <th>{t('netfix.adv.colPublic')}</th>
                  <th>{t('netfix.adv.colReach')}</th>
                  <th>{t('netfix.adv.colHttps')}</th>
                </tr>
              </thead>
              <tbody>
                {report.hosts.map((h) => (
                  <tr key={h.host}>
                    <td className="mono small">
                      {h.host}
                      {h.port !== null ? `:${h.port}` : ''}
                    </td>
                    <td className="mono small">{dnsCell(h.systemDns)}</td>
                    <td className="mono small">{dnsCell(h.publicDns)}</td>
                    <td className="mono small">{h.reach === null ? t('netfix.adv.none') : h.reach.ms === null ? failed : `${h.reach.ip} (${msText(h.reach.ms, i18n)})`}</td>
                    <td className="mono small">{httpsText(h.httpsProbe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Level>
      <Level min="debug">
        <Card title={t('netfix.debug.title')}>
          <div className="stack">
            <p className="faint small" style={{ margin: 0 }}>
              {t('netfix.debug.took', { ms: fmt.number(Math.round(report.tookMs)) })}
            </p>
            <pre className="netfix-raw mono small" tabIndex={0}>
              {JSON.stringify(report, null, 2)}
            </pre>
          </div>
        </Card>
      </Level>
    </>
  )
}
