/**
 * DNS servers per network adapter. Reading is done here as the normal user;
 * changing them is done by the elevated helper with commands built by
 * buildSetDnsScript / buildResetDnsScript from validated values only.
 */
import { z } from 'zod'
import { ipv4Schema } from '../../shared/schemas'
import type { DnsPresetId } from '../../shared/types'
import { describeExecFailure, ExecError, runPowerShell } from '../exec'

export const dnsPresetIds = ['cloudflare', 'google', 'quad9', 'isp'] as const satisfies readonly DnsPresetId[]
export type { DnsPresetId }

export const DNS_PRESETS: Record<DnsPresetId, { label: string; servers: string[] }> = {
  cloudflare: { label: 'Cloudflare', servers: ['1.1.1.1', '1.0.0.1'] },
  google: { label: 'Google', servers: ['8.8.8.8', '8.8.4.4'] },
  quad9: { label: 'Quad9', servers: ['9.9.9.9', '149.112.112.112'] },
  // Empty = automatic (DHCP): the ISP / router hands out DNS.
  isp: { label: 'ISP default (automatic)', servers: [] }
}

/**
 * Is this exactly the server list of one preset? The helper sets no other DNS (a program that could reach it
 * must not be able to send all lookups to its own server); "automatic" is dns.reset.
 */
export function isOfferedDns(servers: readonly string[]): boolean {
  return Object.values(DNS_PRESETS).some((p) => p.servers.length > 0 && p.servers.length === servers.length && p.servers.every((s, i) => s === servers[i]))
}

export const adapterDnsSchema = z.object({
  interfaceIndex: z.number().int().positive(),
  alias: z.string(),
  description: z.string(),
  servers: z.array(z.string()),
  /** True when the servers were typed in by hand (not from DHCP). */
  isStatic: z.boolean()
})
export type AdapterDns = z.infer<typeof adapterDnsSchema>

const READ_SCRIPT = `
$ErrorActionPreference = 'Stop'
$rows = foreach ($a in Get-NetAdapter | Where-Object Status -eq 'Up') {
  $dns = Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4
  $key = "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\$($a.InterfaceGuid)"
  $static = (Get-ItemProperty -Path $key -Name NameServer -ErrorAction SilentlyContinue).NameServer
  [pscustomobject]@{
    interfaceIndex = [int]$a.ifIndex
    alias = [string]$a.Name
    description = [string]$a.InterfaceDescription
    servers = @($dns.ServerAddresses | ForEach-Object { [string]$_ })
    isStatic = -not [string]::IsNullOrWhiteSpace($static)
  }
}
ConvertTo-Json -InputObject @($rows) -Depth 4 -Compress
`

export function parseDnsJson(text: string): AdapterDns[] {
  const trimmed = text.trim()
  if (trimmed === '') return []
  return z.array(adapterDnsSchema).parse(JSON.parse(trimmed))
}

let dnsReading: Promise<AdapterDns[]> | null = null

/**
 * Reads that overlap share one PowerShell run: Windows answers network-adapter queries one at a time,
 * so several pages reading at once queued up past the time limit. A failure reaches every caller.
 */
export function readDns(): Promise<AdapterDns[]> {
  dnsReading ??= readDnsOnce().finally(() => {
    dnsReading = null
  })
  return dnsReading
}

async function readDnsOnce(): Promise<AdapterDns[]> {
  let out: string
  try {
    out = await runPowerShell(READ_SCRIPT)
  } catch (err) {
    // The ExecError message starts with the whole script, which then filled the error toast.
    // Say what failed and why; the exit code and stderr stay in the message.
    if (err instanceof ExecError) {
      throw new ExecError(`Windows did not report the DNS settings: ${describeExecFailure(err)}`, err.exitCode, err.stdout, err.stderr, err.signal, err.timedOut)
    }
    throw err
  }
  return parseDnsJson(out)
}

function checkIndex(interfaceIndex: number): number {
  return z.number().int().positive().max(100000).parse(interfaceIndex)
}

export function buildSetDnsScript(interfaceIndex: number, servers: readonly string[]): string {
  const idx = checkIndex(interfaceIndex)
  const list = z.array(ipv4Schema).min(1).max(4).parse(servers)
  return `$ErrorActionPreference = 'Stop'; Set-DnsClientServerAddress -InterfaceIndex ${idx} -ServerAddresses ${list.map((s) => `'${s}'`).join(',')}`
}

export function buildResetDnsScript(interfaceIndex: number): string {
  const idx = checkIndex(interfaceIndex)
  return `$ErrorActionPreference = 'Stop'; Set-DnsClientServerAddress -InterfaceIndex ${idx} -ResetServerAddresses`
}

export const dnsSnapshotSchema = z.object({
  takenAt: z.string(),
  adapters: z.array(adapterDnsSchema)
})
export type DnsSnapshot = z.infer<typeof dnsSnapshotSchema>

export type DnsAction = { kind: 'set'; interfaceIndex: number; servers: string[] } | { kind: 'reset'; interfaceIndex: number }

/** Action that applies a preset to one adapter. */
export function presetAction(interfaceIndex: number, preset: DnsPresetId): DnsAction {
  const servers = DNS_PRESETS[preset].servers
  return servers.length === 0 ? { kind: 'reset', interfaceIndex } : { kind: 'set', interfaceIndex, servers: [...servers] }
}

/** Actions that put the adapters in a snapshot back the way they were. */
export function restoreActions(snapshot: DnsSnapshot): DnsAction[] {
  return snapshot.adapters.map((a): DnsAction => {
    const servers = a.servers.filter((s) => ipv4Schema.safeParse(s).success).slice(0, 4)
    return a.isStatic && servers.length > 0
      ? { kind: 'set', interfaceIndex: a.interfaceIndex, servers }
      : { kind: 'reset', interfaceIndex: a.interfaceIndex }
  })
}
