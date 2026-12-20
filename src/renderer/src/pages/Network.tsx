import { useSearchTab } from '../search/tabs'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Activity, FileText, Gauge, Globe, Plus, RefreshCw, Stethoscope, Trash, Undo2, Wifi } from 'lucide-react' // pplay: the sub-navigation's icons
import type { AdapterDns, DnsPresetId } from '../../../shared/types'
import { invoke } from '../api'
import { useI18n } from '../i18n'
import { useApp } from '../state'
import { useNetworkSamples } from '../hooks'
import { AsyncButton, Badge, Button, Card, Field, LatencyGraph, Notice, Spinner } from '../components/ui'
import { CardGrid, Page, PageHeader, Rows, Section, SubNavViews, type SubView } from '../components/ds' // pplay
import { Term } from '../components/Term'
import { HelperSetupButton } from '../components/HelperSetupButton'
// netq: begin (imports)
import { DnsBenchCard } from './netq/DnsBench'
import { DoctorTab } from './netq/Doctor'
import { QualityTab } from './netq/Quality'
import './netq/netq.css'
import './pplay/pplay.css' // pplay
// netq: end (imports)
// isp: begin (imports)
import { IspReportTab } from './netq/IspReport'
// isp: end (imports)
import { WifiTab } from './netq/Wifi' // wifi
import { PingHoursCard } from './netq/PingHours' // pinghours
import { NetFixCard } from './netfix/NetFix' // netfix
import { DlPauseCard } from './dlpause/DlPauseCard' // dlpause
// netbasic: begin (imports)
import { DnsStatusRow, NetStatusRow } from './netbasic/NetBasic'
import { Level, useLevel } from '../levels'
// netbasic: end (imports)
import { MAX_TARGETS, MAX_TARGET_LABEL, msText, newPingTarget, pctText } from './network-logic'

/** Public DNS presets. Product names stay as they are; `null` is the provider's own (DHCP) setting, worded per language. */
const DNS_PRESETS: { id: DnsPresetId; label: string | null; servers: string | null }[] = [
  { id: 'cloudflare', label: 'Cloudflare', servers: '1.1.1.1, 1.0.0.1' },
  { id: 'google', label: 'Google', servers: '8.8.8.8, 8.8.4.4' },
  { id: 'quad9', label: 'Quad9', servers: '9.9.9.9, 149.112.112.112' },
  { id: 'isp', label: null, servers: null }
]

function DnsCard(): ReactNode {
  const { status, run, info } = useApp()
  const { t, fmt } = useI18n()
  const [adapters, setAdapters] = useState<AdapterDns[] | null>(null)
  const load = useCallback(async () => {
    setAdapters(null)
    const a = await run(t('network.dns.read'), () => invoke('network:dns'))
    setAdapters(a ?? [])
  }, [run, t])
  useEffect(() => {
    void load()
  }, [load])
  const helperMissing = status.helper.state === 'not-installed'

  return (
    <Card searchId="p.perf.network.network.dns.title"
      title={t('network.dns.title')}
      icon={Globe}
      className="span-all"
      actions={
        <>
          {status.dnsSnapshotAt && (
            <AsyncButton
              size="small"
              icon={Undo2}
              onRun={async () => {
                await run(t('network.dns.restoreRun'), () => invoke('network:restoreDns'), t('network.dns.restored'))
                await load()
              }}
            >
              {t('network.dns.restore')}
            </AsyncButton>
          )}
          <AsyncButton size="small" variant="ghost" icon={RefreshCw} onRun={load}>
            {t('network.refresh')}
          </AsyncButton>
        </>
      }
    >
      <div className="stack">
        {helperMissing && !info.safeMode && (
          <Notice tone="warn">
            {t('network.dns.needsHelper')}
            <HelperSetupButton />
          </Notice>
        )}
        {status.dnsSnapshotAt && (
          <Notice tone="info">{t('network.dns.changedOn', { when: `${fmt.date(Date.parse(status.dnsSnapshotAt))} ${fmt.time(Date.parse(status.dnsSnapshotAt))}` })}</Notice>
        )}
        {adapters === null ? (
          <div className="row">
            <Spinner /> <span className="muted">{t('network.dns.reading')}</span>
          </div>
        ) : adapters.length === 0 ? (
          <div className="empty">{t('network.dns.noAdapters')}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('network.dns.adapter')}</th>
                <th>{t('network.dns.now')}</th>
                <th>{t('network.dns.source')}</th>
                <th>{t('network.dns.switchTo')}</th>
              </tr>
            </thead>
            <tbody>
              {adapters.map((a) => (
                <tr key={a.interfaceIndex}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{a.alias}</div>
                    <div className="faint small">{a.description}</div>
                  </td>
                  <td className="mono small">{a.servers.length ? a.servers.join(', ') : '-'}</td>
                  <td>{a.isStatic ? <Badge tone="accent">{t('network.dns.byHand')}</Badge> : <Badge>{t('network.dns.automatic')}</Badge>}</td>
                  <td>
                    <div className="btn-row">
                      {DNS_PRESETS.map((p) => {
                        const label = p.label ?? t('network.dns.ispDefault')
                        return (
                          <AsyncButton
                            key={p.id}
                            size="small"
                            title={p.servers ?? t('network.dns.dhcp')}
                            disabled={helperMissing || info.safeMode}
                            onRun={async () => {
                              await run(t('network.dns.setRun', { preset: label }), () => invoke('network:setDns', a.interfaceIndex, p.id), t('network.dns.setDone', { adapter: a.alias, preset: label }))
                              await load()
                            }}
                          >
                            {label}
                          </AsyncButton>
                        )
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {/* netbasic: the raw adapter list */}
        {adapters !== null && (
          <Level min="debug">
            <pre className="netbasic-raw mono small" tabIndex={0} aria-label={t('netbasic.debug.adaptersAria')}>
              {JSON.stringify(adapters, null, 2)}
            </pre>
          </Level>
        )}
      </div>
    </Card>
  )
}

/** The original live-ping cards. They (and the overlay's ping) only run while this tab is mounted. */
function PingTab(): ReactNode {
  const { data, run } = useApp()
  const i18n = useI18n()
  const { t } = i18n
  const { targets, error } = useNetworkSamples()
  const [label, setLabel] = useState('')
  const [host, setHost] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const targetsCfg = data.settings.pingTargets

  const add = async (): Promise<void> => {
    const made = newPingTarget(label, host, targetsCfg, t)
    if (!made.ok) {
      setProblem(made.problem)
      return
    }
    setProblem(null)
    const saved = await run(t('network.ping.addRun'), () => invoke('settings:update', { pingTargets: [...targetsCfg, made.target] }), t('network.ping.added'))
    // Only a saved target empties the form; after a failure the person can correct what they typed.
    if (saved !== undefined) {
      setLabel('')
      setHost('')
    }
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <CardGrid columns={2}>{/* pplay */}
        {targets.map((target) => (
          <Card
            key={target.id}
            title={target.label}
            icon={Activity}
            actions={
              <>
                <span className="faint small mono">{target.host}</span>
                <Button
                  size="small"
                  variant="ghost"
                  iconOnly
                  icon={Trash}
                  aria-label={t('network.ping.removeAria', { label: target.label })}
                  title={targetsCfg.length <= 1 ? t('network.ping.keepOne') : undefined}
                  disabled={targetsCfg.length <= 1}
                  onClick={() => void run(t('network.ping.removeRun'), () => invoke('settings:update', { pingTargets: targetsCfg.filter((x) => x.id !== target.id) }))}
                />
              </>
            }
          >
            <div className="stack">
              <div className="stat-row">
                <div className="stat">
                  <span className="label">{t('network.ping.now')}</span>
                  <span className="value">{msText(target.stats.last, i18n)}</span>
                </div>
                <div className="stat">
                  <span className="label">{t('network.ping.average')}</span>
                  <span className="value">{msText(target.stats.avg, i18n, 1)}</span>
                </div>
                <div className="stat">
                  <span className="label">
                    <Term id="jitter">{t('network.ping.jitter')}</Term>
                  </span>
                  <span className="value">{msText(target.stats.jitter, i18n, 1)}</span>
                </div>
                <div className="stat">
                  <span className="label">
                    <Term id="packetLoss">{t('network.ping.loss')}</Term>
                  </span>
                  <span className="value" style={{ color: target.stats.lossPercent > 0 ? 'var(--danger)' : undefined }}>
                    {pctText(target.stats.lossPercent, i18n, 1)}
                  </span>
                </div>
              </div>
              <LatencyGraph samples={target.samples} label={t('network.ping.graphAria', { label: target.label })} />
            </div>
          </Card>
        ))}
        <Card title={t('network.ping.addTitle')} icon={Plus} searchId="network.addPing">
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void add()
            }}
          >
            <Field searchId="p.perf.network.network.ping.name" label={t('network.ping.name')} htmlFor="nt-label">
              <input
                id="nt-label"
                className="input"
                value={label}
                maxLength={MAX_TARGET_LABEL + 20}
                placeholder={t('network.ping.namePlaceholder')}
                onChange={(e) => {
                  setLabel(e.target.value)
                  setProblem(null)
                }}
              />
            </Field>
            <Field searchId="p.perf.network.network.ping.host" label={t('network.ping.host')} htmlFor="nt-host">
              <input
                id="nt-host"
                className="input mono"
                value={host}
                placeholder={t('network.ping.hostPlaceholder')}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? 'nt-problem' : undefined}
                onChange={(e) => {
                  setHost(e.target.value)
                  setProblem(null)
                }}
              />
            </Field>
            {(problem || targetsCfg.length >= MAX_TARGETS) && (
              <p className="small" id="nt-problem" role="status" style={{ margin: 0 }}>
                {problem ?? t('network.target.full', { max: MAX_TARGETS })}
              </p>
            )}
            <div className="btn-row">
              <button type="submit" className="btn primary" disabled={host.trim() === '' || targetsCfg.length >= MAX_TARGETS}>
                {t('network.ping.add')}
              </button>
            </div>
          </form>
        </Card>
      </CardGrid>
      {/* netbasic: the raw statistics of each target */}
      <Level min="debug">
        <Card title={t('netbasic.debug.pingTitle')}>
          <pre className="netbasic-raw mono small" tabIndex={0}>
            {JSON.stringify(
              targets.map(({ samples, ...rest }) => ({ ...rest, samples: samples.length })),
              null,
              2
            )}
          </pre>
        </Card>
      </Level>
    </>
  )
}

// netq: begin (page)
type NetTab = 'ping' | 'quality' | 'dns' | 'doctor' | 'isp' | 'wifi'

/** pplay: the sub-navigation's icon for each group. */
const TAB_ICON = { ping: Activity, quality: Gauge, dns: Globe, doctor: Stethoscope, isp: FileText, wifi: Wifi } as const

export function NetworkPage(): ReactNode {
  const [tab, setTab] = useSearchTab<NetTab>('network', ['ping', 'quality', 'dns', 'doctor', 'isp', 'wifi'], 'ping')
  const { t } = useI18n()
  const tabs: NetTab[] = ['ping', 'quality', 'dns', 'doctor', 'isp', 'wifi']
  // netbasic: begin (Basic shows the fix card, a plain status and the DNS in use; the tabs are Advanced)
  const { allows } = useLevel()
  if (!allows('advanced')) {
    return (
      <Page>
        {/* pplay: header, "Fix my connection" as the hero, then the status and the downloads */}
        <PageHeader title={t('network.title')} description={t('pplay.net.sub')} />
        <NetFixCard />
        <Section title={t('pplay.net.sec.status')} sub={t('pplay.net.sec.statusSub')}>
          <Card>
            <Rows>
              <NetStatusRow />
              <DnsStatusRow />
            </Rows>
          </Card>
        </Section>
        <Section title={t('pplay.net.sec.play')} sub={t('pplay.net.sec.playSub')}>
          <DlPauseCard /> {/* dlpause */}
        </Section>
      </Page>
    )
  }
  // netbasic: end
  // pplay: one group at a time in a sub-navigation. Only the open group is mounted (as with the tabs before):
  // the live ping and the quality monitor measure only while their group is on screen.
  const content = (id: NetTab): ReactNode => {
    if (id !== tab) return null
    switch (id) {
      case 'ping':
        return (
          <>
            <PingTab />
            <div className="pplay-gap"><DlPauseCard /></div> {/* dlpause */}
          </>
        )
      case 'quality':
        return <QualityTab />
      case 'dns':
        return (
          <CardGrid columns={2}>
            <DnsCard />
            <DnsBenchCard />
          </CardGrid>
        )
      case 'doctor':
        return <DoctorTab onOpenDns={() => setTab('dns')} />
      case 'isp':
        return <IspReportTab onOpenQuality={() => setTab('quality')} />
      case 'wifi':
        return <div data-search-id="network.wifi"><WifiTab onOpenQuality={() => setTab('quality')} onOpenDoctor={() => setTab('doctor')} /></div> // wifi
    }
  }
  const views: SubView[] = tabs.map((id) => ({ id, label: t(`network.tab.${id}`), sub: t(`pplay.net.view.${id}.sub`), icon: TAB_ICON[id], content: content(id) }))
  return (
    <Page>
      <PageHeader title={t('network.title')} description={t('pplay.net.subAdv')} />
      <PingHoursCard /> {/* pinghours */}
      <div className="pplay-gap"><NetFixCard /></div> {/* netfix */}
      <div className="pplay-gap-lg">
        <SubNavViews page="network" label={t('pplay.net.nav')} views={views} initial="ping" />
      </div>
    </Page>
  )
}
// netq: end (page)
