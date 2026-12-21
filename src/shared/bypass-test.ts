/** The Bypass page's Test button: is a service really reachable, read from a "Fix my connection" probe report. */
import type { NetfixHostProbe, NetfixProbeReport } from './netfix'

/** Bypass profiles carry no typed list of the services they cover, so the test always checks both. */
export const BYPASS_TEST_SERVICES = ['roblox', 'discord'] as const
export type BypassTestService = (typeof BYPASS_TEST_SERVICES)[number]
/** Product names, the same in every language. */
export const BYPASS_TEST_NAMES: Record<BypassTestService, string> = { roblox: 'Roblox', discord: 'Discord' }

/** A web host counts only when it answered over HTTPS (any status below 500); others when the connect worked. */
function hostReachable(h: NetfixHostProbe): boolean {
  return h.https ? h.httpsProbe?.ok === true : h.reach !== null && h.reach.ms !== null
}

/** Every checked host of the service must be reachable. */
export function serviceReachable(report: NetfixProbeReport, service: BypassTestService): boolean {
  const hosts = report.hosts.filter((h) => h.service === service)
  if (hosts.length === 0) throw new Error(`The connection check returned no ${service} hosts.`)
  return hosts.every(hostReachable)
}
