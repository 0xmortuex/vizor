/** The Bypass page's Test button: reachable / not reachable from typed probe fields (src/shared/bypass-test.ts). */
import { describe, expect, it } from 'vitest'
import { serviceReachable } from '../src/shared/bypass-test'
import { NETFIX_HOSTS, type NetfixHostProbe, type NetfixHostSpec, type NetfixProbeReport } from '../src/shared/netfix'

const okDns = { ok: true, addresses: ['1.2.3.4'], ms: 12, error: null }

function host(spec: NetfixHostSpec, patch: Partial<NetfixHostProbe> = {}): NetfixHostProbe {
  return {
    ...spec,
    systemDns: okDns,
    publicDns: okDns,
    reach: { ip: '1.2.3.4', method: 'tcp', ms: 30, error: null },
    httpsProbe: { ok: true, status: 200, ms: 80, error: null },
    ...patch
  }
}

function report(hosts: NetfixHostProbe[]): NetfixProbeReport {
  return {
    at: 0,
    target: { kind: 'roblox' },
    gameName: null,
    usedStandIn: false,
    internet: { tcp: { host: '1.1.1.1', port: 443, ms: 15, error: null }, https: { ok: true, status: 204, ms: 60, error: null } },
    hosts,
    tookMs: 900,
    fake: false
  }
}

const [www, apis] = NETFIX_HOSTS.roblox as [NetfixHostSpec, NetfixHostSpec]

describe('serviceReachable', () => {
  it('is reachable when every host answers over HTTPS', () => {
    expect(serviceReachable(report([host(www), host(apis)]), 'roblox')).toBe(true)
  })

  it('a 4xx answer still counts: the server was reached', () => {
    expect(serviceReachable(report([host(www, { httpsProbe: { ok: true, status: 403, ms: 50, error: null } }), host(apis)]), 'roblox')).toBe(true)
  })

  it('is not reachable when the TLS request is cut (DPI) even though TCP connected', () => {
    expect(serviceReachable(report([host(www), host(apis, { httpsProbe: { ok: false, status: null, ms: null, error: 'ECONNRESET' } })]), 'roblox')).toBe(false)
  })

  it('is not reachable when the name did not resolve (no HTTPS probe)', () => {
    expect(serviceReachable(report([host(www, { systemDns: { ok: false, addresses: [], ms: null, error: 'x' }, reach: null, httpsProbe: null }), host(apis)]), 'roblox')).toBe(false)
  })

  it('a non-web host counts when the connect worked', () => {
    const spec: NetfixHostSpec = { host: 'x', service: 'roblox', port: 1, https: false }
    expect(serviceReachable(report([host(spec, { httpsProbe: null })]), 'roblox')).toBe(true)
    expect(serviceReachable(report([host(spec, { httpsProbe: null, reach: { ip: '1.2.3.4', method: 'tcp', ms: null, error: 'timeout' } })]), 'roblox')).toBe(false)
  })

  it('only looks at the asked service and throws when it has no hosts', () => {
    const r = report([host(www), ...NETFIX_HOSTS.discord.map((d) => host(d, { httpsProbe: null }))])
    expect(serviceReachable(r, 'roblox')).toBe(true)
    expect(serviceReachable(r, 'discord')).toBe(false)
    expect(() => serviceReachable(report([host(www)]), 'discord')).toThrow()
  })
})
