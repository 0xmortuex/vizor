/**
 * The Network page in Basic: a plain connection status from the live ping and a plain "Using: <provider>"
 * for DNS. Pure logic, tested in tests/netbasic.test.ts; the cards are in pages/netbasic/.
 */
import type { AdapterDns, PingSample, PingStats } from './types'

/** The DNS servers of the presets the app can switch to (the same lists as src/main/network/dns.ts; the test pins them). */
export const DNS_PROVIDER_SERVERS = {
  cloudflare: ['1.1.1.1', '1.0.0.1'],
  google: ['8.8.8.8', '8.8.4.4'],
  quad9: ['9.9.9.9', '149.112.112.112']
} as const satisfies Record<string, readonly string[]>

/** A known public DNS, the internet provider's automatic DNS, or servers set by hand that are none of the presets. */
export type DnsProvider = keyof typeof DNS_PROVIDER_SERVERS | 'automatic' | 'custom'

const KNOWN = Object.entries(DNS_PROVIDER_SERVERS) as [keyof typeof DNS_PROVIDER_SERVERS, readonly string[]][]

/** One adapter's providers: 'automatic', the known public DNS its servers belong to, or 'custom' if any server is unknown. */
function providersOf(a: AdapterDns): DnsProvider[] {
  if (!a.isStatic) return ['automatic']
  const ids = a.servers.map((s) => KNOWN.find(([, servers]) => servers.includes(s))?.[0])
  if (ids.some((id) => id === undefined)) return ['custom']
  return ids as DnsProvider[]
}

/**
 * The providers the connected adapters use, each once, in adapter order. An adapter without DNS servers (a VPN
 * tunnel, a virtual switch) answers no lookups and is left out. Empty when no adapter has a DNS server.
 */
export function dnsProviders(adapters: readonly AdapterDns[]): DnsProvider[] {
  const out: DnsProvider[] = []
  for (const a of adapters) {
    if (a.servers.length === 0) continue
    for (const p of providersOf(a)) if (!out.includes(p)) out.push(p)
  }
  return out
}

/** Limits of the plain status. Loss and jitter use the same limits as the Quality tab's verdict (src/main/netq/stats.ts). */
export const NET_STATUS_LIMITS = {
  /** This many lost replies in a row (and none answered since) means no connection. */
  offlineStreak: 3,
  unstableLossPercent: 2,
  unstableJitterMs: 15,
  slowAvgMs: 100
} as const

export type NetStatus = 'waiting' | 'offline' | 'unstable' | 'slow' | 'good'

/** One target's live samples in a word: is the connection there, and is it fine for playing? */
export function netStatus(samples: readonly PingSample[], stats: PingStats): NetStatus {
  const L = NET_STATUS_LIMITS
  if (samples.length === 0) return 'waiting'
  const recent = samples.slice(-L.offlineStreak)
  if (recent.length === L.offlineStreak && recent.every((s) => s.ms === null)) return 'offline'
  if (stats.avg === null) return 'waiting'
  if (stats.lossPercent >= L.unstableLossPercent || (stats.jitter !== null && stats.jitter >= L.unstableJitterMs)) return 'unstable'
  if (stats.avg >= L.slowAvgMs) return 'slow'
  return 'good'
}
