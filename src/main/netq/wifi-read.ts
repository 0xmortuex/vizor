/**
 * The real, read-only readers behind the Wi-Fi shield: two netsh queries and one powercfg query.
 * None of them changes anything or needs administrator rights.
 */
import type { WifiPowerSaving } from '../../shared/wifi'
import type { NetqTargetData } from '../../shared/netq'
import { parsePowerQuery } from '../boost2/logic'
import { readRegValue } from '../boost2/real-ops'
import { runFile } from '../exec'
import type { NetqFixture } from './fixture'

const WLAN_SUBGROUP = '19cbb8fa-5279-450e-9fac-8a3d5fedd0c1'
const WLAN_POWER_SAVING = '12bbebe6-58d6-4636-95bb-3217ef867c1a'

export async function readWlanInterfaces(): Promise<string> {
  return (await runFile('netsh.exe', ['wlan', 'show', 'interfaces'], 8000)).stdout
}

export async function readWlanNetworks(): Promise<string> {
  return (await runFile('netsh.exe', ['wlan', 'show', 'networks', 'mode=bssid'], 8000)).stdout
}

export async function readWlanPowerSaving(): Promise<WifiPowerSaving> {
  const { stdout } = await runFile('powercfg.exe', ['/query', 'SCHEME_CURRENT', WLAN_SUBGROUP, WLAN_POWER_SAVING], 8000)
  return parsePowerQuery(stdout)
}

// wifiscan: begin
const LOCATION_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location'

/** Windows Location for the PC ("Allow" / "Deny"); null when the value is not there. Raises on anything else. */
export async function readLocationOn(): Promise<boolean | null> {
  const r = await readRegValue(LOCATION_KEY, 'Value')
  if (!r.present) return null
  if (r.data === 'Allow') return true
  if (r.data === 'Deny') return false
  throw new Error(`unexpected Windows Location value "${String(r.data)}"`)
}

/** Test fixture: the past pings as a game server target, so the shield picks them. */
export function fixturePastPings(pings: readonly (number | null)[], end: number): NetqTargetData {
  const samples = pings.map((ms, i) => ({ at: end - (pings.length - i) * 1000, ms }))
  const got = pings.filter((p): p is number => p !== null)
  return {
    id: 'fixture-past',
    label: 'Fixture game server',
    host: '127.0.0.1',
    method: 'icmp',
    port: null,
    source: 'game',
    gameName: 'Fixture game',
    samples,
    stats: { count: pings.length, received: got.length, lossPercent: 0, last: null, min: null, avg: null, max: null, p95: null, jitter: null },
    verdict: { kind: 'unknown', text: '' },
    error: null
  }
}
// wifiscan: end

/** Test fixture (safe mode only): each read of the link returns the next canned netsh output, looping. */
export function fixtureWifiReaders(wifi: NonNullable<NetqFixture['wifi']>): {
  readInterfaces: () => Promise<string>
  readNetworks: () => Promise<string>
  readPowerSaving: () => Promise<WifiPowerSaving>
  readLocation: () => Promise<boolean | null>
} {
  let n = 0
  return {
    readInterfaces: async () => {
      const lines = wifi.interfaces[n % wifi.interfaces.length] as string[]
      n++
      return `${lines.join('\r\n')}\r\n`
    },
    readNetworks: async () => `${(wifi.networks ?? []).join('\r\n')}\r\n`,
    readPowerSaving: async () => wifi.powerSaving ?? { ac: 0, dc: 0 },
    readLocation: async () => wifi.locationOn ?? true // wifiscan
  }
}
