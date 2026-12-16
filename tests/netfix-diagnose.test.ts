/**
 * "Fix my connection": the pure decision (src/shared/netfix.ts) with made-up probe results for every
 * cause, the DNS pick, and the probe runner (src/main/netfix/probe.ts) and its safe-mode fakes.
 */
import { describe, expect, it } from 'vitest'
import {
  diagnoseNetfix,
  isBogusAddress,
  netfixFixed,
  pickFastestDns,
  NETFIX_HOSTS,
  type NetfixBypassContext,
  type NetfixHostProbe,
  type NetfixHostSpec,
  type NetfixProbeReport
} from '../src/shared/netfix'
import type { DnsBenchResult, DnsBenchRow } from '../src/shared/netq'
import { netfixHostsFor, runNetfixProbes, type NetfixProbeDeps } from '../src/main/netfix/probe'
import { fakeNetfixDeps, netfixScenario } from '../src/main/netfix/fake'

const okDns = { ok: true, addresses: ['162.159.135.232'], ms: 12, error: null }
const failDns = { ok: false, addresses: [], ms: null, error: 'queryA ETIMEOUT' }

function host(spec: NetfixHostSpec, patch: Partial<NetfixHostProbe> = {}): NetfixHostProbe {
  return {
    ...spec,
    systemDns: okDns,
    publicDns: okDns,
    reach: { ip: '162.159.135.232', method: 'tcp', ms: 30, error: null },
    httpsProbe: { ok: true, status: 200, ms: 80, error: null },
    ...patch
  }
}

const discord = NETFIX_HOSTS.discord
const roblox = NETFIX_HOSTS.roblox

function report(hosts: NetfixHostProbe[], online = true): NetfixProbeReport {
  return {
    at: 0,
    target: { kind: 'discord' },
    gameName: null,
    usedStandIn: false,
    internet: {
      tcp: { host: '1.1.1.1', port: 443, ms: online ? 15 : null, error: null },
      https: online ? { ok: true, status: 204, ms: 60, error: null } : { ok: false, status: null, ms: null, error: 'timeout' }
    },
    hosts,
    tookMs: 900,
    fake: false
  }
}

const ctx: NetfixBypassContext = { state: 'stopped', profileId: null, zapretMissing: false, helperMissing: false, profiles: ['roblox'], gameProfileId: null }
const blocked = { reach: { ip: '162.159.135.232', method: 'tcp' as const, ms: 30, error: null }, httpsProbe: { ok: false, status: null, ms: null, error: 'read ECONNRESET' } }
const steps = (d: ReturnType<typeof diagnoseNetfix>): string[] => d.steps.map((s) => `${s.id}:${s.status}`)

describe('diagnoseNetfix', () => {
  it('everything fine: no cause, no fix, every step passes', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h))), ctx)
    expect(d.cause).toBe('none')
    expect(d.fix).toEqual({ kind: 'none' })
    expect(steps(d)).toEqual(['internet:pass', 'dns:pass', 'dpi:pass', 'bypass:pass', 'servers:pass'])
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.notNeeded')
  })

  it('offline: stops at the first step, the rest is not checked', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, { systemDns: failDns, publicDns: failDns, reach: null, httpsProbe: null })), false), ctx)
    expect(d.cause).toBe('offline')
    expect(d.fix).toEqual({ kind: 'none' })
    expect(steps(d)).toEqual(['internet:fail', 'dns:skip', 'dpi:skip', 'bypass:skip', 'servers:skip'])
  })

  it('online when only the neutral HTTPS answers (TCP to 1.1.1.1 filtered)', () => {
    const r = report(discord.map((h) => host(h)))
    r.internet.tcp.ms = null
    expect(diagnoseNetfix(r, ctx).cause).toBe('none')
  })

  it('DNS: the system DNS fails, a public one answers -> switch DNS', () => {
    const d = diagnoseNetfix(report([host(discord[0] as NetfixHostSpec, { systemDns: failDns, httpsProbe: null }), host(discord[1] as NetfixHostSpec)]), ctx)
    expect(d.cause).toBe('dns')
    expect(d.fix).toEqual({ kind: 'dns' })
    expect(d.causeHosts).toEqual(['discord.com'])
    expect(steps(d)).toEqual(['internet:pass', 'dns:fail', 'dpi:skip', 'bypass:skip', 'servers:skip'])
  })

  it('DNS: a blocked name answered with a bogus address counts as not found', () => {
    const poisoned = { ok: true, addresses: ['127.0.0.1'], ms: 3, error: null }
    const d = diagnoseNetfix(report(discord.map((h) => host(h, { systemDns: poisoned }))), ctx)
    expect(d.cause).toBe('dns')
  })

  it('DNS fix needs the admin helper first', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, { systemDns: failDns, httpsProbe: null }))), { ...ctx, helperMissing: true })
    expect(d.cause).toBe('dns')
    expect(d.fix).toEqual({ kind: 'install-helper' })
  })

  it('DNS: no DNS finds it anywhere -> no fix offered', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, { systemDns: failDns, publicDns: failDns, reach: null, httpsProbe: null }))), ctx)
    expect(d.cause).toBe('dns-everywhere')
    expect(d.fix).toEqual({ kind: 'none' })
    expect(d.steps.find((s) => s.id === 'dns')?.result).toBe('dns.failEverywhere')
  })

  it('DPI on Discord with the bypass off -> start the Roblox + Discord profile', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), ctx)
    expect(d.cause).toBe('dpi')
    expect(d.fix).toEqual({ kind: 'start-bypass', profileId: 'roblox', addRoblox: false, stopFirst: false })
    expect(steps(d)).toEqual(['internet:pass', 'dns:pass', 'dpi:fail', 'bypass:fail', 'servers:skip'])
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.off')
  })

  it('DPI on Roblox or Discord without the Roblox + Discord profile -> add the preset, then start it', () => {
    for (const hosts of [roblox, discord]) {
      const d = diagnoseNetfix(report(hosts.map((h) => host(h, blocked))), { ...ctx, profiles: ['custom'] })
      expect(d.fix).toEqual({ kind: 'start-bypass', profileId: 'roblox', addRoblox: true, stopFirst: false })
    }
  })

  it('DPI on Roblox while another profile runs -> switch profiles', () => {
    const d = diagnoseNetfix(report(roblox.map((h) => host(h, blocked))), { ...ctx, state: 'running', profileId: 'custom', profiles: ['custom', 'roblox'] })
    expect(d.cause).toBe('dpi')
    expect(d.fix).toEqual({ kind: 'start-bypass', profileId: 'roblox', addRoblox: false, stopFirst: true })
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.otherProfile')
  })

  it('DPI with the right profile already running -> the bypass is not helping; open the Bypass page', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), { ...ctx, state: 'running', profileId: 'roblox' })
    expect(d.cause).toBe('bypass-not-helping')
    expect(d.fix).toEqual({ kind: 'open-bypass' })
  })

  it('DPI with Zapret not installed -> install it (before the helper)', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), { ...ctx, zapretMissing: true, helperMissing: true })
    expect(d.fix).toEqual({ kind: 'install-zapret' })
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.notInstalled')
  })

  it('DPI with no admin helper -> set it up', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), { ...ctx, helperMissing: true })
    expect(d.fix).toEqual({ kind: 'install-helper' })
  })

  it('DPI while another program runs winws -> open the Bypass page, change nothing', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), { ...ctx, state: 'external' })
    expect(d.fix).toEqual({ kind: 'open-bypass' })
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.external')
  })

  it('DPI while the bypass is starting -> wait, no fix', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), { ...ctx, state: 'starting' })
    expect(d.cause).toBe('bypass-busy')
    expect(d.fix).toEqual({ kind: 'none' })
  })

  it('DPI on a game with no profile at all -> open the Bypass page', () => {
    const spec: NetfixHostSpec = { host: 'store.steampowered.com', service: 'game', port: 443, https: true }
    const d = diagnoseNetfix(report([host(spec, blocked)]), { ...ctx, profiles: [] })
    expect(d.fix).toEqual({ kind: 'open-bypass' })
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.noProfile')
  })

  it('a game: its own bypass profile is the one started', () => {
    const spec: NetfixHostSpec = { host: 'store.steampowered.com', service: 'game', port: 443, https: true }
    const d = diagnoseNetfix(report([host(spec, blocked)]), { ...ctx, profiles: ['roblox', 'valo'], gameProfileId: 'valo' })
    expect(d.fix).toEqual({ kind: 'start-bypass', profileId: 'valo', addRoblox: false, stopFirst: false })
  })

  it('their servers: an HTTP 5xx answer', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, { httpsProbe: { ok: false, status: 503, ms: 90, error: 'HTTP 503' } }))), ctx)
    expect(d.cause).toBe('servers')
    expect(d.fix).toEqual({ kind: 'none' })
    expect(steps(d)).toEqual(['internet:pass', 'dns:pass', 'dpi:pass', 'bypass:pass', 'servers:fail'])
  })

  it('their servers: nothing answers at the address', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h, { reach: { ip: '1.2.3.4', method: 'tcp', ms: null, error: null }, httpsProbe: { ok: false, status: null, ms: null, error: 'timeout' } }))), ctx)
    expect(d.cause).toBe('servers')
  })

  it('a game server (ping, no HTTPS): the DPI step is skipped; no answer means their servers', () => {
    const spec: NetfixHostSpec = { host: '203.0.113.5', service: 'game', port: null, https: false }
    const ok = diagnoseNetfix(report([host(spec, { systemDns: null, publicDns: null, reach: { ip: '203.0.113.5', method: 'icmp', ms: 40, error: null }, httpsProbe: null })]), ctx)
    expect(ok.cause).toBe('none')
    expect(ok.steps.find((s) => s.id === 'dpi')).toMatchObject({ status: 'skip', result: 'dpi.notWeb' })
    const down = diagnoseNetfix(report([host(spec, { systemDns: null, publicDns: null, reach: { ip: '203.0.113.5', method: 'icmp', ms: null, error: null }, httpsProbe: null })]), ctx)
    expect(down.cause).toBe('servers')
  })

  it('the bypass step says "on" when it runs and nothing is blocked', () => {
    const d = diagnoseNetfix(report(discord.map((h) => host(h))), { ...ctx, state: 'running', profileId: 'roblox' })
    expect(d.steps.find((s) => s.id === 'bypass')?.result).toBe('bypass.on')
  })

  it('earlier steps win: DNS trouble on one host hides a DPI block on another', () => {
    const d = diagnoseNetfix(report([host(discord[0] as NetfixHostSpec, { systemDns: failDns, httpsProbe: null }), host(roblox[0] as NetfixHostSpec, blocked)]), ctx)
    expect(d.cause).toBe('dns')
  })

  it('netfixFixed compares before and after', () => {
    const dpi = diagnoseNetfix(report(discord.map((h) => host(h, blocked))), ctx)
    const fine = diagnoseNetfix(report(discord.map((h) => host(h))), ctx)
    const servers = diagnoseNetfix(report(discord.map((h) => host(h, { httpsProbe: { ok: false, status: 502, ms: 1, error: null } }))), ctx)
    expect(netfixFixed(dpi, fine)).toBe('fixed')
    expect(netfixFixed(dpi, dpi)).toBe('same')
    expect(netfixFixed(dpi, servers)).toBe('other')
  })
})

describe('isBogusAddress', () => {
  it('flags the addresses a blocking DNS hands out', () => {
    for (const ip of ['0.0.0.0', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.1.1']) expect(isBogusAddress(ip), ip).toBe(true)
    for (const ip of ['162.159.135.232', '172.32.0.1', '8.8.8.8', '2606:4700::1']) expect(isBogusAddress(ip), ip).toBe(false)
  })
})

describe('pickFastestDns', () => {
  const row = (id: string, presetId: DnsBenchRow['presetId'], rank: number | null, median: number | null, ok = 30, failed = 0): DnsBenchRow => ({
    id,
    label: id,
    servers: ['1.1.1.1'],
    presetId,
    rank,
    ok,
    failed,
    median,
    avg: median,
    p95: median,
    min: median,
    max: median,
    note: null
  })
  const bench = (rows: DnsBenchRow[]): DnsBenchResult => ({ at: 0, names: ['a'], runs: 3, rows, caveat: '' })

  it('takes the best-ranked public preset, never the provider DNS or the "current" row', () => {
    expect(pickFastestDns(bench([row('isp', 'isp', 1, 5), row('current', null, 2, 6), row('google', 'google', 3, 9), row('cloudflare', 'cloudflare', 4, 10)]))?.id).toBe('google')
  })

  it('skips an unreliable row', () => {
    expect(pickFastestDns(bench([row('quad9', 'quad9', 1, 8, 20, 10), row('cloudflare', 'cloudflare', 2, 10)]))?.id).toBe('cloudflare')
  })

  it('null when no public preset answered', () => {
    expect(pickFastestDns(bench([row('cloudflare', 'cloudflare', null, null, 0, 5), row('isp', 'isp', 1, 5)]))).toBeNull()
  })
})

describe('runNetfixProbes', () => {
  const base = { games: () => [{ id: 'valo', name: 'Valorant' }, { id: 'cs', name: 'CS2' }], gameServers: (id: string) => (id === 'cs' ? [{ host: '203.0.113.5', port: null }] : []) }

  it('picks the hosts per choice; a game without servers uses Steam as a stand-in', () => {
    expect(netfixHostsFor({ kind: 'discord' }, base).hosts).toEqual(NETFIX_HOSTS.discord)
    expect(netfixHostsFor({ kind: 'everything' }, base).hosts).toHaveLength(6)
    expect(netfixHostsFor({ kind: 'game', gameId: 'valo' }, base)).toMatchObject({ gameName: 'Valorant', usedStandIn: true, hosts: NETFIX_HOSTS.steam })
    expect(netfixHostsFor({ kind: 'game', gameId: 'cs' }, base)).toMatchObject({ usedStandIn: false, hosts: [{ host: '203.0.113.5', service: 'game', port: null, https: false }] })
    expect(() => netfixHostsFor({ kind: 'game', gameId: 'nope' }, base)).toThrow(/No game/)
  })

  it('records every probe; a failing lookup becomes a failed result, HTTPS is skipped without a system answer', async () => {
    const calls: string[] = []
    const deps: NetfixProbeDeps = {
      ...base,
      resolve: async (servers, name) => {
        calls.push(`dns ${servers.join()} ${name}`)
        if (servers[0] === '192.168.1.1' && name === 'discord.com') throw new Error('ETIMEOUT')
        return ['162.159.135.232']
      },
      systemDnsServers: () => ['192.168.1.1'],
      publicDnsServers: ['1.1.1.1'],
      tcp: async (h) => {
        calls.push(`tcp ${h}`)
        return 20
      },
      icmp: async () => 10,
      https: async (url) => {
        calls.push(`https ${url}`)
        return { ok: true, status: 200, ms: 50, error: null }
      },
      internetHost: { host: '1.1.1.1', port: 443 },
      neutralHttps: async () => ({ ok: true, status: 204, ms: 40, error: null }),
      now: () => 0
    }
    const r = await runNetfixProbes({ kind: 'discord' }, deps)
    const first = r.hosts[0] as NetfixHostProbe
    expect(first.systemDns).toMatchObject({ ok: false, error: 'ETIMEOUT' })
    expect(first.publicDns).toMatchObject({ ok: true })
    expect(first.reach).toMatchObject({ ip: '162.159.135.232', ms: 20 })
    expect(first.httpsProbe).toBeNull()
    expect(r.hosts[1]?.httpsProbe).toMatchObject({ ok: true })
    expect(calls).toContain('https https://gateway.discord.gg/')
    expect(calls).not.toContain('https https://discord.com/')
    expect(r.internet.tcp.ms).toBe(20)
  })

  it('a probe that throws is reported, not hidden', async () => {
    const deps = { ...fakeNetfixDeps('ok', base), tcp: async () => Promise.reject(new Error('refused')) }
    const r = await runNetfixProbes({ kind: 'roblox' }, deps)
    expect(r.internet.tcp).toMatchObject({ ms: null, error: 'refused' })
    expect(r.hosts[0]?.reach).toMatchObject({ ms: null, error: 'refused' })
  })
})

describe('safe-mode fakes', () => {
  const base = { games: () => [], gameServers: () => [] }
  const ctxOff: NetfixBypassContext = { state: 'stopped', profileId: null, zapretMissing: false, helperMissing: false, profiles: ['roblox'], gameProfileId: null }

  it('each scenario leads to its cause', async () => {
    const expected = { ok: 'none', offline: 'offline', dns: 'dns', dpi: 'dpi', servers: 'servers' } as const
    for (const [scenario, cause] of Object.entries(expected)) {
      const r = await runNetfixProbes({ kind: 'discord' }, fakeNetfixDeps(scenario as keyof typeof expected, base))
      expect(diagnoseNetfix(r, ctxOff).cause, scenario).toBe(cause)
    }
  })

  it('the scenario is only read in safe mode', () => {
    expect(netfixScenario({}, true)).toBe('dpi')
    expect(netfixScenario({ VIZOR_NETFIX_SCENARIO: 'dns' }, true)).toBe('dns')
    expect(netfixScenario({}, false)).toBeNull()
    expect(() => netfixScenario({ VIZOR_NETFIX_SCENARIO: 'dns' }, false)).toThrow(/safe/i)
    expect(() => netfixScenario({ VIZOR_NETFIX_SCENARIO: 'weird' }, true)).toThrow(/must be one of/)
  })
})
