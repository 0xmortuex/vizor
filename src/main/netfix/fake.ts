/**
 * Safe mode (VIZOR_SAFE_MODE=1): "Fix my connection" never sends anything. These made-up probes stand in
 * for the network; VIZOR_NETFIX_SCENARIO picks what they show (default "dpi"). Refused outside safe mode.
 */
import { DNS_PRESETS } from '../network/dns'
import type { NetfixProbeDeps } from './probe'

export const NETFIX_SCENARIOS = ['ok', 'offline', 'dns', 'dpi', 'servers'] as const
export type NetfixScenario = (typeof NETFIX_SCENARIOS)[number]

export function netfixScenario(env: NodeJS.ProcessEnv, safeMode: boolean): NetfixScenario | null {
  const raw = env['VIZOR_NETFIX_SCENARIO']
  if (!safeMode) {
    if (raw !== undefined && raw !== '') throw new Error('VIZOR_NETFIX_SCENARIO only works together with VIZOR_SAFE_MODE=1.')
    return null
  }
  if (raw === undefined || raw === '') return 'dpi'
  const found = NETFIX_SCENARIOS.find((s) => s === raw)
  if (!found) throw new Error(`VIZOR_NETFIX_SCENARIO must be one of ${NETFIX_SCENARIOS.join(', ')}, got "${raw}".`)
  return found
}

const PUBLIC = DNS_PRESETS.cloudflare.servers

/** Probe dependencies that answer from the scenario. Small fixed delays so the page shows its progress. */
export function fakeNetfixDeps(scenario: NetfixScenario, base: Pick<NetfixProbeDeps, 'games' | 'gameServers'>): NetfixProbeDeps {
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const neutral = ['1.1.1.1', 'connectivitycheck.gstatic.com']
  return {
    ...base,
    systemDnsServers: () => ['192.168.1.1'],
    publicDnsServers: PUBLIC,
    internetHost: { host: '1.1.1.1', port: 443 },
    now: () => performance.now(),
    resolve: async (servers) => {
      await wait(40)
      if (scenario === 'offline') throw new Error('queryA ECONNREFUSED (fake)')
      if (scenario === 'dns' && servers.join() !== PUBLIC.join()) throw new Error('queryA ETIMEOUT (fake)')
      return ['203.0.113.10']
    },
    tcp: async (host) => {
      await wait(60)
      if (scenario === 'offline') return null
      return neutral.includes(host) ? 18 : 42
    },
    icmp: async () => {
      await wait(60)
      return scenario === 'offline' ? null : 40
    },
    neutralHttps: async () => {
      await wait(120)
      return scenario === 'offline' ? { ok: false, status: null, ms: null, error: 'getaddrinfo ENOTFOUND (fake)' } : { ok: true, status: 204, ms: 61, error: null }
    },
    https: async () => {
      await wait(150)
      if (scenario === 'dpi') return { ok: false, status: null, ms: null, error: 'read ECONNRESET (fake)' }
      if (scenario === 'servers') return { ok: false, status: 503, ms: 88, error: 'HTTP 503 (fake)' }
      return { ok: true, status: 200, ms: 95, error: null }
    }
  }
}
