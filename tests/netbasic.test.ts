/** The Network page in Basic (src/shared/netbasic.ts): the DNS in use and the plain connection status. */
import { describe, expect, it } from 'vitest'
import { DNS_PROVIDER_SERVERS, dnsProviders, NET_STATUS_LIMITS, netStatus } from '../src/shared/netbasic'
import type { AdapterDns, PingSample, PingStats } from '../src/shared/types'
import { DNS_PRESETS } from '../src/main/network/dns'
import { VERDICT_LIMITS } from '../src/main/netq/stats'

const adapter = (servers: string[], isStatic: boolean, i = 1): AdapterDns => ({ interfaceIndex: i, alias: `A${i}`, description: '', servers, isStatic })

describe('dnsProviders', () => {
  it('uses the same servers as the presets the app switches to', () => {
    for (const [id, servers] of Object.entries(DNS_PROVIDER_SERVERS)) expect(servers, id).toEqual(DNS_PRESETS[id as keyof typeof DNS_PROVIDER_SERVERS].servers)
  })

  it('names a preset set by hand', () => {
    expect(dnsProviders([adapter(['1.1.1.1', '1.0.0.1'], true)])).toEqual(['cloudflare'])
    expect(dnsProviders([adapter(['8.8.8.8'], true)])).toEqual(['google'])
    expect(dnsProviders([adapter(['9.9.9.9', '149.112.112.112'], true)])).toEqual(['quad9'])
  })

  it('an adapter on automatic DNS uses the provider, whatever servers the router hands out', () => {
    expect(dnsProviders([adapter(['192.168.1.1'], false)])).toEqual(['automatic'])
    expect(dnsProviders([adapter(['1.1.1.1'], false)])).toEqual(['automatic'])
  })

  it('leaves out adapters without DNS servers (VPN tunnels, virtual switches)', () => {
    expect(dnsProviders([adapter([], false, 1), adapter([], true, 2)])).toEqual([])
    expect(dnsProviders([adapter([], false, 1), adapter(['1.1.1.1'], true, 2)])).toEqual(['cloudflare'])
  })

  it('names each known provider when servers of several are mixed', () => {
    expect(dnsProviders([adapter(['8.8.8.8', '9.9.9.9'], true)])).toEqual(['google', 'quad9'])
  })

  it('servers set by hand that are not one preset are custom', () => {
    expect(dnsProviders([adapter(['94.140.14.14'], true)])).toEqual(['custom'])
    expect(dnsProviders([adapter(['1.1.1.1', '94.140.14.14'], true)])).toEqual(['custom'])
  })

  it('lists each provider once, in adapter order; none without adapters', () => {
    expect(dnsProviders([])).toEqual([])
    expect(dnsProviders([adapter(['1.1.1.1'], true, 1), adapter(['10.0.0.1'], false, 2), adapter(['1.0.0.1'], true, 3)])).toEqual(['cloudflare', 'automatic'])
  })
})

describe('netStatus', () => {
  const stats = (over: Partial<PingStats> = {}): PingStats => ({ last: 20, avg: 20, min: 18, max: 25, jitter: 2, lossPercent: 0, count: 10, ...over })
  const samples = (...ms: (number | null)[]): PingSample[] => ms.map((v, i) => ({ at: i * 1000, ms: v }))

  it('keeps the same loss and jitter limits as the Quality verdict', () => {
    expect(NET_STATUS_LIMITS.unstableLossPercent).toBe(VERDICT_LIMITS.losingLossPercent)
    expect(NET_STATUS_LIMITS.unstableJitterMs).toBe(VERDICT_LIMITS.spikyJitterMs)
    expect(NET_STATUS_LIMITS.slowAvgMs).toBe(VERDICT_LIMITS.slowAvgMs)
  })

  it('waits for the first reply', () => {
    expect(netStatus([], stats({ count: 0, avg: null, last: null }))).toBe('waiting')
    expect(netStatus(samples(null), stats({ avg: null, last: null, lossPercent: 100, count: 1 }))).toBe('waiting')
  })

  it('is offline after three lost replies in a row', () => {
    expect(netStatus(samples(20, null, null, null), stats({ last: null, lossPercent: 75 }))).toBe('offline')
    expect(netStatus(samples(null, null, 20), stats({ lossPercent: 66 }))).not.toBe('offline')
  })

  it('is unstable with loss or jitter at the limit', () => {
    expect(netStatus(samples(20, 20), stats({ lossPercent: 2 }))).toBe('unstable')
    expect(netStatus(samples(20, 20), stats({ jitter: 15 }))).toBe('unstable')
  })

  it('is slow with a high but steady delay, good otherwise', () => {
    expect(netStatus(samples(120, 120), stats({ avg: 120 }))).toBe('slow')
    expect(netStatus(samples(20, 20), stats())).toBe('good')
  })
})
