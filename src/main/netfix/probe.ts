/**
 * "Fix my connection" probes. Read-only: it reuses the network tooling that already exists (the
 * doctor's neutral TCP and HTTPS checks, its HTTPS HEAD request, the DNS benchmark's private
 * resolver, the quality monitor's TCP connect and ping) and only reports what it saw. The decision
 * is made by diagnoseNetfix (src/shared/netfix.ts); nothing here changes DNS, the bypass or anything else.
 */
import net from 'node:net'
import { z } from 'zod'
import {
  NETFIX_HOSTS,
  type NetfixDnsProbe,
  type NetfixHostProbe,
  type NetfixHostSpec,
  type NetfixHttpsProbe,
  type NetfixProbeReport,
  type NetfixTarget
} from '../../shared/netfix'
import type { NetqGameServer } from '../../shared/netq'

/** Long enough for a slow line, short enough that a DPI-dropped handshake does not stall the check. */
export const NETFIX_TCP_TIMEOUT_MS = 3000

export interface NetfixProbeDeps {
  /** Look a name up with these DNS servers (the DNS benchmark's private resolver: the system's DNS stays untouched). */
  resolve: (servers: string[], name: string) => Promise<string[]>
  systemDnsServers: () => string[]
  publicDnsServers: string[]
  tcp: (host: string, port: number) => Promise<number | null>
  icmp: (host: string) => Promise<number | null>
  /** HEAD request; the doctor's httpsHead. */
  https: (url: string) => Promise<NetfixHttpsProbe>
  /** The doctor's neutral internet host and HTTPS check. */
  internetHost: { host: string; port: number }
  neutralHttps: () => Promise<NetfixHttpsProbe>
  games: () => { id: string; name: string }[]
  gameServers: (gameId: string) => NetqGameServer[]
  now: () => number
}

const addressList = z.array(z.string())
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The hosts one choice checks; for a game without servers, Steam's servers stand in. */
export function netfixHostsFor(target: NetfixTarget, deps: Pick<NetfixProbeDeps, 'games' | 'gameServers'>): { hosts: NetfixHostSpec[]; gameName: string | null; usedStandIn: boolean } {
  switch (target.kind) {
    case 'discord':
      return { hosts: NETFIX_HOSTS.discord, gameName: null, usedStandIn: false }
    case 'roblox':
      return { hosts: NETFIX_HOSTS.roblox, gameName: null, usedStandIn: false }
    case 'everything':
      return { hosts: [...NETFIX_HOSTS.discord, ...NETFIX_HOSTS.roblox, ...NETFIX_HOSTS.steam], gameName: null, usedStandIn: false }
    case 'game': {
      const game = deps.games().find((g) => g.id === target.gameId)
      if (!game) throw new Error(`No game with the id "${target.gameId}".`)
      const servers = deps.gameServers(target.gameId)
      if (servers.length === 0) return { hosts: NETFIX_HOSTS.steam, gameName: game.name, usedStandIn: true }
      return { hosts: servers.map((s) => ({ host: s.host, service: 'game' as const, port: s.port, https: false })), gameName: game.name, usedStandIn: false }
    }
  }
}

async function dnsProbe(deps: NetfixProbeDeps, servers: string[], name: string): Promise<NetfixDnsProbe> {
  if (servers.length === 0) return { ok: false, addresses: [], ms: null, error: 'No DNS server is set on this PC.' }
  const t0 = deps.now()
  try {
    const addresses = addressList.parse(await deps.resolve(servers, name))
    return { ok: addresses.length > 0, addresses, ms: deps.now() - t0, error: null }
  } catch (e) {
    return { ok: false, addresses: [], ms: null, error: errText(e) }
  }
}

async function hostProbe(deps: NetfixProbeDeps, spec: NetfixHostSpec): Promise<NetfixHostProbe> {
  const isIp = net.isIP(spec.host) !== 0
  const [systemDns, publicDns] = isIp
    ? [null, null]
    : await Promise.all([dnsProbe(deps, deps.systemDnsServers(), spec.host), dnsProbe(deps, deps.publicDnsServers, spec.host)])
  const ip = isIp ? spec.host : (systemDns?.addresses[0] ?? publicDns?.addresses[0] ?? null)

  const reachTask = async (): Promise<NetfixHostProbe['reach']> => {
    if (ip === null) return null
    const method = spec.port === null ? 'icmp' : 'tcp'
    try {
      const ms = spec.port === null ? await deps.icmp(ip) : await deps.tcp(ip, spec.port)
      return { ip, method, ms, error: null }
    } catch (e) {
      return { ip, method, ms: null, error: errText(e) }
    }
  }
  // The HTTPS request goes through the system's own lookup, so it only says something when that worked.
  const httpsTask = async (): Promise<NetfixHttpsProbe | null> => (spec.https && (isIp || systemDns?.ok === true) ? deps.https(`https://${spec.host}/`) : null)

  const [reach, httpsProbe] = await Promise.all([reachTask(), httpsTask()])
  return { ...spec, systemDns, publicDns, reach, httpsProbe }
}

export async function runNetfixProbes(target: NetfixTarget, deps: NetfixProbeDeps): Promise<NetfixProbeReport> {
  const started = deps.now()
  const { hosts, gameName, usedStandIn } = netfixHostsFor(target, deps)
  const internetTcp = async (): Promise<NetfixProbeReport['internet']['tcp']> => {
    const { host, port } = deps.internetHost
    try {
      return { host, port, ms: await deps.tcp(host, port), error: null }
    } catch (e) {
      return { host, port, ms: null, error: errText(e) }
    }
  }
  const [tcp, https, probes] = await Promise.all([internetTcp(), deps.neutralHttps(), Promise.all(hosts.map((h) => hostProbe(deps, h)))])
  return { at: Date.now(), target, gameName, usedStandIn, internet: { tcp, https }, hosts: probes, tookMs: deps.now() - started, fake: false }
}
