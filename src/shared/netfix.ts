/**
 * "Fix my connection": what is checked for Discord, Roblox, a game or everything, the raw probe results
 * the main process returns, and the pure decision that turns them into one cause and one fix.
 *
 * Order of the steps: internet reachable -> DNS finds the service -> blocked by DPI -> the bypass ->
 * the service's own servers. The first step that fails is the cause; the later steps are skipped.
 * Nothing here touches the system: the fix is only named, the page runs it when the person presses it.
 */
import { z } from 'zod'
import { idSchema } from './schemas'
import type { DnsBenchResult, DnsBenchRow } from './netq'
import type { BypassState, DnsPresetId } from './types'
import { DEFAULT_BYPASS_PROFILE_ID } from './zapret'

export const NETFIX_KINDS = ['discord', 'roblox', 'game', 'everything'] as const
export type NetfixKind = (typeof NETFIX_KINDS)[number]

export const netfixTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('discord') }).strict(),
  z.object({ kind: z.literal('roblox') }).strict(),
  z.object({ kind: z.literal('everything') }).strict(),
  z.object({ kind: z.literal('game'), gameId: idSchema }).strict()
])
export type NetfixTarget = z.infer<typeof netfixTargetSchema>

/** Which service a host belongs to; picks the bypass profile that covers it. */
export type NetfixService = 'discord' | 'roblox' | 'steam' | 'game'

export interface NetfixHostSpec {
  host: string
  service: NetfixService
  /** TCP port to try; null = the OS ping (a game server the person typed without a port). */
  port: number | null
  /** A TLS (HTTPS) request is made too. Only web services; the DPI step needs it. */
  https: boolean
}

/** The hosts each choice checks. Two per service: the site and one the app itself talks to. */
export const NETFIX_HOSTS: Record<'discord' | 'roblox' | 'steam', NetfixHostSpec[]> = {
  discord: [
    { host: 'discord.com', service: 'discord', port: 443, https: true },
    { host: 'gateway.discord.gg', service: 'discord', port: 443, https: true }
  ],
  roblox: [
    { host: 'www.roblox.com', service: 'roblox', port: 443, https: true },
    { host: 'apis.roblox.com', service: 'roblox', port: 443, https: true }
  ],
  steam: [
    { host: 'store.steampowered.com', service: 'steam', port: 443, https: true },
    { host: 'api.steampowered.com', service: 'steam', port: 443, https: true }
  ]
}

// ---- raw probe results (main -> page) -------------------------------------------

export interface NetfixDnsProbe {
  ok: boolean
  addresses: string[]
  ms: number | null
  error: string | null
}

export interface NetfixHttpsProbe {
  ok: boolean
  status: number | null
  ms: number | null
  error: string | null
}

export interface NetfixHostProbe extends NetfixHostSpec {
  /** null when the host is already an IP address. */
  systemDns: NetfixDnsProbe | null
  /** The same name asked of a public DNS (Cloudflare) directly; null when the host is an IP. */
  publicDns: NetfixDnsProbe | null
  /** TCP connect (or ping) to the first address found; null when no address was found. */
  reach: { ip: string; method: 'tcp' | 'icmp'; ms: number | null; error: string | null } | null
  /** null when not a web service, or when the name did not resolve through the system DNS. */
  httpsProbe: NetfixHttpsProbe | null
}

export interface NetfixProbeReport {
  at: number
  target: NetfixTarget
  /** The game's name for kind "game"; null otherwise. */
  gameName: string | null
  /** Kind "game" without servers set: Steam's servers stood in. */
  usedStandIn: boolean
  internet: {
    tcp: { host: string; port: number; ms: number | null; error: string | null }
    https: NetfixHttpsProbe
  }
  hosts: NetfixHostProbe[]
  /** How long the whole check took (ms). */
  tookMs: number
  /** Safe mode: the results are made up, nothing was sent anywhere. */
  fake: boolean
}

// ---- the decision ----------------------------------------------------------------

export type NetfixStepId = 'internet' | 'dns' | 'dpi' | 'bypass' | 'servers'
export type NetfixStepStatus = 'pass' | 'fail' | 'skip'

/** The plain-words result of a step: an i18n key under "netfix.result.". */
export type NetfixResultKey =
  | 'skipped'
  | 'internet.pass'
  | 'internet.fail'
  | 'dns.pass'
  | 'dns.fail'
  | 'dns.failEverywhere'
  | 'dpi.pass'
  | 'dpi.fail'
  | 'dpi.notWeb'
  | 'bypass.external'
  | 'bypass.busy'
  | 'bypass.notInstalled'
  | 'bypass.noHelper'
  | 'bypass.noProfile'
  | 'bypass.notHelping'
  | 'bypass.otherProfile'
  | 'bypass.off'
  | 'bypass.on'
  | 'bypass.notNeeded'
  | 'servers.pass'
  | 'servers.fail'

export interface NetfixStep {
  id: NetfixStepId
  status: NetfixStepStatus
  result: NetfixResultKey
  /** Hosts this step is about (failing ones for a fail). */
  hosts: string[]
}

export type NetfixCause = 'offline' | 'dns' | 'dns-everywhere' | 'dpi' | 'bypass-not-helping' | 'bypass-busy' | 'servers' | 'none'

export type NetfixFix =
  | { kind: 'none' }
  /** Run the existing DNS benchmark and switch to its fastest public DNS. */
  | { kind: 'dns' }
  /** The existing Zapret download/import card. */
  | { kind: 'install-zapret' }
  /** The existing one-time admin helper setup. */
  | { kind: 'install-helper' }
  /** Start this bypass profile (adding the Roblox preset first, or stopping the running profile first). */
  | { kind: 'start-bypass'; profileId: string; addRoblox: boolean; stopFirst: boolean }
  /** Another program runs winws: the app cannot change it; open the Bypass page. */
  | { kind: 'open-bypass' }

export interface NetfixBypassContext {
  state: BypassState
  profileId: string | null
  /** Settings point at the app's own Zapret copy and nothing was imported into it. */
  zapretMissing: boolean
  helperMissing: boolean
  /** Ids of the bypass profiles that exist. */
  profiles: string[]
  /** For kind "game": the game's own bypass profile, if it has one. */
  gameProfileId: string | null
}

export interface NetfixDiagnosis {
  steps: NetfixStep[]
  cause: NetfixCause
  fix: NetfixFix
  /** Hosts behind the cause (empty for "none" and "offline"). */
  causeHosts: string[]
}

/** The default profile (Roblox + Discord), the one the existing "Add Roblox preset" creates. */
export const NETFIX_ROBLOX_PROFILE = DEFAULT_BYPASS_PROFILE_ID

/** Answers a DNS server gives instead of a real address when it blocks a name. */
export function isBogusAddress(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return a === 0 || a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

const dnsWorks = (d: NetfixDnsProbe | null): boolean => d === null || (d.ok && d.addresses.length > 0 && !d.addresses.every(isBogusAddress))

/** The TLS request got no HTTP answer at all although the TCP connection opened: what DPI does to a blocked name. */
function looksBlocked(h: NetfixHostProbe): boolean {
  return h.https && h.reach !== null && h.reach.ms !== null && h.httpsProbe !== null && !h.httpsProbe.ok && h.httpsProbe.status === null
}

/** The service answered with a server error, or nothing answers at its address. */
function looksDown(h: NetfixHostProbe): boolean {
  if (h.httpsProbe !== null && h.httpsProbe.status !== null && h.httpsProbe.status >= 500) return true
  return h.reach !== null && h.reach.ms === null
}

/** The profile that covers a blocked service. */
function wantedProfile(service: NetfixService, ctx: NetfixBypassContext): { profileId: string; addRoblox: boolean } | null {
  if (service === 'roblox' || service === 'discord') {
    return { profileId: NETFIX_ROBLOX_PROFILE, addRoblox: !ctx.profiles.includes(NETFIX_ROBLOX_PROFILE) }
  }
  if (service === 'game' && ctx.gameProfileId !== null && ctx.profiles.includes(ctx.gameProfileId)) return { profileId: ctx.gameProfileId, addRoblox: false }
  if (ctx.profiles.includes(NETFIX_ROBLOX_PROFILE)) return { profileId: NETFIX_ROBLOX_PROFILE, addRoblox: false }
  const first = ctx.profiles[0]
  return first === undefined ? null : { profileId: first, addRoblox: false }
}

/** The fix for a blocked service, from the bypass's state. */
function bypassFix(service: NetfixService, ctx: NetfixBypassContext): { cause: NetfixCause; fix: NetfixFix; result: NetfixResultKey } {
  if (ctx.state === 'external') return { cause: 'dpi', fix: { kind: 'open-bypass' }, result: 'bypass.external' }
  if (ctx.state === 'starting' || ctx.state === 'stopping') return { cause: 'bypass-busy', fix: { kind: 'none' }, result: 'bypass.busy' }
  if (ctx.zapretMissing) return { cause: 'dpi', fix: { kind: 'install-zapret' }, result: 'bypass.notInstalled' }
  if (ctx.helperMissing) return { cause: 'dpi', fix: { kind: 'install-helper' }, result: 'bypass.noHelper' }
  const want = wantedProfile(service, ctx)
  if (want === null) return { cause: 'dpi', fix: { kind: 'open-bypass' }, result: 'bypass.noProfile' }
  if (ctx.state === 'running') {
    if (ctx.profileId === want.profileId) return { cause: 'bypass-not-helping', fix: { kind: 'open-bypass' }, result: 'bypass.notHelping' }
    return { cause: 'dpi', fix: { kind: 'start-bypass', ...want, stopFirst: true }, result: 'bypass.otherProfile' }
  }
  return { cause: 'dpi', fix: { kind: 'start-bypass', ...want, stopFirst: false }, result: 'bypass.off' }
}

/** Probe results + the bypass's state -> the steps, the one cause and the one fix. */
export function diagnoseNetfix(r: NetfixProbeReport, ctx: NetfixBypassContext): NetfixDiagnosis {
  const steps: NetfixStep[] = []
  const skipRest = (from: NetfixStepId[]): void => {
    for (const id of from) steps.push({ id, status: 'skip', result: 'skipped', hosts: [] })
  }
  const all = r.hosts.map((h) => h.host)

  // 1. internet
  const online = r.internet.tcp.ms !== null || r.internet.https.ok
  if (!online) {
    steps.push({ id: 'internet', status: 'fail', result: 'internet.fail', hosts: [] })
    skipRest(['dns', 'dpi', 'bypass', 'servers'])
    return { steps, cause: 'offline', fix: { kind: 'none' }, causeHosts: [] }
  }
  steps.push({ id: 'internet', status: 'pass', result: 'internet.pass', hosts: [] })

  // 2. DNS
  const dnsBad = r.hosts.filter((h) => !dnsWorks(h.systemDns))
  if (dnsBad.length > 0) {
    const publicFinds = dnsBad.every((h) => dnsWorks(h.publicDns))
    steps.push({ id: 'dns', status: 'fail', result: publicFinds ? 'dns.fail' : 'dns.failEverywhere', hosts: dnsBad.map((h) => h.host) })
    skipRest(['dpi', 'bypass', 'servers'])
    // Switching DNS goes through the admin helper, so a missing helper is the one thing to do first.
    return publicFinds
      ? { steps, cause: 'dns', fix: ctx.helperMissing ? { kind: 'install-helper' } : { kind: 'dns' }, causeHosts: dnsBad.map((h) => h.host) }
      : { steps, cause: 'dns-everywhere', fix: { kind: 'none' }, causeHosts: dnsBad.map((h) => h.host) }
  }
  steps.push({ id: 'dns', status: 'pass', result: 'dns.pass', hosts: all })

  // 3. DPI
  const web = r.hosts.filter((h) => h.https)
  const blocked = web.filter(looksBlocked)
  if (web.length === 0) {
    steps.push({ id: 'dpi', status: 'skip', result: 'dpi.notWeb', hosts: [] })
  } else if (blocked.length > 0) {
    steps.push({ id: 'dpi', status: 'fail', result: 'dpi.fail', hosts: blocked.map((h) => h.host) })
    // 4. the bypass
    const first = blocked[0] as NetfixHostProbe
    const b = bypassFix(first.service, ctx)
    steps.push({ id: 'bypass', status: 'fail', result: b.result, hosts: blocked.map((h) => h.host) })
    skipRest(['servers'])
    return { steps, cause: b.cause, fix: b.fix, causeHosts: blocked.map((h) => h.host) }
  } else {
    steps.push({ id: 'dpi', status: 'pass', result: 'dpi.pass', hosts: web.map((h) => h.host) })
  }
  steps.push({ id: 'bypass', status: 'pass', result: ctx.state === 'running' || ctx.state === 'external' ? 'bypass.on' : 'bypass.notNeeded', hosts: [] })

  // 5. their servers
  const down = r.hosts.filter(looksDown)
  if (down.length > 0) {
    steps.push({ id: 'servers', status: 'fail', result: 'servers.fail', hosts: down.map((h) => h.host) })
    return { steps, cause: 'servers', fix: { kind: 'none' }, causeHosts: down.map((h) => h.host) }
  }
  steps.push({ id: 'servers', status: 'pass', result: 'servers.pass', hosts: all })
  return { steps, cause: 'none', fix: { kind: 'none' }, causeHosts: [] }
}

/** After a fix and the re-test: did the cause go away? */
export function netfixFixed(before: NetfixDiagnosis, after: NetfixDiagnosis): 'fixed' | 'same' | 'other' {
  if (after.cause === 'none') return 'fixed'
  return after.cause === before.cause ? 'same' : 'other'
}

/** A DNS-benchmark row with at least this share of failed lookups is not picked by the fix. */
export const NETFIX_DNS_MAX_FAILED_SHARE = 0.2

/**
 * The DNS the fix switches to: the benchmark's fastest public preset that answered reliably.
 * The provider's own DNS ("isp") is never picked: that is usually the one that failed.
 */
export function pickFastestDns(bench: DnsBenchResult): (DnsBenchRow & { presetId: Exclude<DnsPresetId, 'isp'> }) | null {
  const ok = bench.rows
    .filter((r): r is DnsBenchRow & { presetId: Exclude<DnsPresetId, 'isp'> } => r.presetId !== null && r.presetId !== 'isp')
    .filter((r) => r.rank !== null && r.median !== null && r.ok > 0 && r.failed / (r.ok + r.failed) < NETFIX_DNS_MAX_FAILED_SHARE)
    .sort((a, b) => (a.rank as number) - (b.rank as number))
  return ok[0] ?? null
}
