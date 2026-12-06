/**
 * The Network page in Basic: a plain connection status from the live ping and which DNS is in use, with
 * the existing Restore DNS when Vizor changed it. Advanced shows the full tabs instead (pages/Network.tsx).
 * Logic: src/shared/netbasic.ts.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Activity, Globe, RefreshCw, Undo2 } from 'lucide-react'
import { dnsProviders, netStatus, type DnsProvider, type NetStatus } from '../../../../shared/netbasic'
import type { AdapterDns } from '../../../../shared/types'
import { invoke } from '../../api'
import { AsyncButton, Card, Notice, Spinner } from '../../components/ui'
import { StatusChip, type ChipTone } from '../../components/ds'
import { useNetworkSamples } from '../../hooks'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { msText } from '../network-logic'
import './netbasic.css'

const STATUS_TONE: Record<NetStatus, ChipTone> = { waiting: 'off', offline: 'danger', unstable: 'warn', slow: 'warn', good: 'ok' }

/** Product names stay as they are; the other two are worded per language. */
const PROVIDER_NAME: Record<Exclude<DnsProvider, 'automatic' | 'custom'>, string> = { cloudflare: 'Cloudflare', google: 'Google', quad9: 'Quad9' }

/** The live ping of the first target in a word, with the current time. Pings only while it is on screen. */
export function NetStatusCard(): ReactNode {
  const i18n = useI18n()
  const { t } = i18n
  const { targets, error } = useNetworkSamples()
  const target = targets[0]
  const status = target ? netStatus(target.samples, target.stats) : 'waiting'
  return (
    <Card title={t('netbasic.ping.title')} icon={Activity} searchId="netbasic.ping">
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="netbasic-status" role="status">
          <StatusChip tone={STATUS_TONE[status]}>{t(`netbasic.status.${status}`)}</StatusChip>
          {target && target.stats.last !== null && <span className="netbasic-ms">{msText(target.stats.last, i18n)}</span>}
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t(`netbasic.statusText.${status}`)}
        </p>
        {target && (
          <p className="faint small" style={{ margin: 0 }}>
            {t('netbasic.ping.to', { label: target.label })}
          </p>
        )}
      </div>
    </Card>
  )
}

/** "Using: Cloudflare" for the connected adapters, and Restore DNS while Vizor's change is in place. */
export function DnsStatusCard(): ReactNode {
  const { status, run } = useApp()
  const { t } = useI18n()
  const [adapters, setAdapters] = useState<AdapterDns[] | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => {
    setAdapters(null)
    setFailed(false)
    const a = await run(t('network.dns.read'), () => invoke('network:dns'))
    // run() already showed the error; the card says it could not read instead of pretending there is nothing.
    if (a === undefined) setFailed(true)
    else setAdapters(a)
  }, [run, t])
  useEffect(() => {
    void load()
  }, [load])

  const name = (p: DnsProvider): string => (p === 'automatic' ? t('netbasic.dns.automatic') : p === 'custom' ? t('netbasic.dns.custom') : PROVIDER_NAME[p])
  const providers = adapters ? dnsProviders(adapters) : []

  return (
    <Card
      title={t('netbasic.dns.title')}
      icon={Globe}
      searchId="netbasic.dns"
      actions={
        <AsyncButton size="small" variant="ghost" icon={RefreshCw} onRun={load}>
          {t('network.refresh')}
        </AsyncButton>
      }
    >
      <div className="stack">
        {failed ? (
          <p className="small" style={{ margin: 0 }}>
            {t('netbasic.dns.readFailed')}
          </p>
        ) : adapters === null ? (
          <div className="row">
            <Spinner /> <span className="muted">{t('network.dns.reading')}</span>
          </div>
        ) : providers.length === 0 ? (
          <p className="small" style={{ margin: 0 }}>
            {t(adapters.length === 0 ? 'network.dns.noAdapters' : 'netbasic.dns.none')}
          </p>
        ) : (
          <p className="netbasic-using" style={{ margin: 0 }}>
            {t('netbasic.dns.using', { providers: providers.map(name).join(', ') })}
          </p>
        )}
        {status.dnsSnapshotAt && (
          <>
            <Notice tone="info">{t('netbasic.dns.changed')}</Notice>
            <div className="btn-row">
              <AsyncButton
                icon={Undo2}
                onRun={async () => {
                  await run(t('network.dns.restoreRun'), () => invoke('network:restoreDns'), t('network.dns.restored'))
                  await load()
                }}
              >
                {t('network.dns.restore')}
              </AsyncButton>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}
