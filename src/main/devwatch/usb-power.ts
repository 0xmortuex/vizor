/**
 * "Allow the computer to turn off this device to save power" (Device Manager > Power Management) for one
 * USB device. Windows keeps that tick box in the WMI class root\wmi:MSPower_DeviceEnable, one instance per
 * device that has it, named `<instance id>_0`. Reading it works as a normal user; changing it needs
 * administrator rights, so the change goes through the admin helper's `usbpower.set` command (see
 * src/helper/handlers.ts), which runs ONLY the script built by `buildUsbPowerSetScript` below.
 *
 * Every script is built from an id that passed `isUsbInstanceId` (letters, digits, `\ _ & . -` only), put
 * into a PowerShell single-quoted string; the builders raise for anything else.
 */
import { runPowerShell } from '../exec'
import { psQuote } from '../helper/setup'
import { isUsbInstanceId, normalizeInstanceId, POWER_NODE_ROLES, vidPidOf, type DevicePowerNode } from '../../shared/devwatch'
import { z } from 'zod'

function checkedId(id: string): string {
  if (!isUsbInstanceId(id)) throw new Error(`devwatch: refused: "${id.slice(0, 80)}" is not the instance id of a USB device`)
  return id
}

/** Read-only: the device's name, its parent hub, and every node of it (and the hub) that has the setting. */
export function buildUsbPowerInspectScript(deviceId: string): string {
  const id = checkedId(deviceId)
  const vp = vidPidOf(id)
  return [
    "$ErrorActionPreference = 'Stop'",
    `$id = ${psQuote(id)}`,
    `$vp = ${psQuote(vp === null ? '' : `${vp}&MI_`)}`,
    '$usb = @{}',
    `foreach ($e in @(Get-CimInstance -ClassName Win32_PnPEntity -Filter "PNPDeviceID LIKE 'USB%'")) { $usb[([string]$e.PNPDeviceID).ToUpperInvariant()] = $e }`,
    '$dev = $usb[$id.ToUpperInvariant()]',
    "if ($null -eq $dev) { throw ('The device ' + $id + ' is not connected now.') }",
    '$parent = [string](Get-PnpDeviceProperty -InstanceId $id -KeyName DEVPKEY_Device_Parent).Data',
    '$nodes = @()',
    'foreach ($m in @(Get-CimInstance -Namespace root\\wmi -ClassName MSPower_DeviceEnable)) {',
    "  $n = ([string]$m.InstanceName -replace '_\\d+$', '').ToUpperInvariant()",
    '  $role = $null',
    "  if ($n -ieq $id) { $role = 'device' } elseif ($parent -ne '' -and $n -ieq $parent) { $role = 'hub' } elseif ($vp -ne '' -and $n.StartsWith($vp, [System.StringComparison]::OrdinalIgnoreCase)) { $role = 'interface' }",
    '  if ($null -ne $role) { $d = $usb[$n]; $nodes += [pscustomobject]@{ instanceId = $n; name = $(if ($null -ne $d) { [string]$d.Name } else { $null }); role = $role; allowPowerOff = [bool]$m.Enable } }',
    '}',
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ name = [string]$dev.Name; parent = $parent; nodes = @($nodes) })'
  ].join('\n')
}

/** Read-only: the setting of one node; prints true / false, or "none" when the node does not have it. */
export function buildUsbPowerReadScript(instanceId: string): string {
  const id = checkedId(instanceId)
  return [
    "$ErrorActionPreference = 'Stop'",
    `$want = ${psQuote(`${id}_0`)}`,
    '$m = @(Get-CimInstance -Namespace root\\wmi -ClassName MSPower_DeviceEnable | Where-Object { $_.InstanceName -ieq $want })',
    "if ($m.Count -eq 0) { 'none' } elseif ($m.Count -gt 1) { throw 'More than one power setting matches this device.' } elseif ([bool]$m[0].Enable) { 'true' } else { 'false' }"
  ].join('\n')
}

/**
 * The ONE thing the admin helper's `usbpower.set` runs: set "allow the computer to turn off this device" of
 * exactly one existing USB device node, then read it back. Prints {"before":bool,"after":bool}.
 * It changes nothing when the device is not present, is not a USB device, or has no such setting.
 */
export function buildUsbPowerSetScript(instanceId: string, allowPowerOff: boolean): string {
  const id = checkedId(instanceId)
  return [
    "$ErrorActionPreference = 'Stop'",
    `$id = ${psQuote(id)}`,
    `$want = ${psQuote(`${id}_0`)}`,
    `$allow = ${allowPowerOff ? '$true' : '$false'}`,
    `$dev = @(Get-CimInstance -ClassName Win32_PnPEntity -Filter "PNPDeviceID LIKE 'USB%'" | Where-Object { ([string]$_.PNPDeviceID) -ieq $id })`,
    "if ($dev.Count -ne 1) { throw ('The USB device ' + $id + ' is not connected now; nothing was changed.') }",
    '$m = @(Get-CimInstance -Namespace root\\wmi -ClassName MSPower_DeviceEnable | Where-Object { $_.InstanceName -ieq $want })',
    "if ($m.Count -ne 1) { throw ('The device ' + $id + ' has no power-saving setting; nothing was changed.') }",
    '$before = [bool]$m[0].Enable',
    'if ($before -ne $allow) { Set-CimInstance -InputObject $m[0] -Property @{ Enable = $allow } }',
    '$now = @(Get-CimInstance -Namespace root\\wmi -ClassName MSPower_DeviceEnable | Where-Object { $_.InstanceName -ieq $want })',
    'ConvertTo-Json -Compress -InputObject ([pscustomobject]@{ before = $before; after = [bool]$now[0].Enable })'
  ].join('\n')
}

export const usbPowerSetOutputSchema = z.object({ before: z.boolean(), after: z.boolean() }).strict()

export function parseUsbPowerSetOutput(stdout: string): { before: boolean; after: boolean } {
  return usbPowerSetOutputSchema.parse(JSON.parse(stdout.trim()))
}

const inspectOutputSchema = z.object({
  name: z.string(),
  parent: z.string(),
  nodes: z.array(z.object({ instanceId: z.string(), name: z.string().nullable(), role: z.enum(POWER_NODE_ROLES), allowPowerOff: z.boolean() }))
})

export interface UsbPowerInspection {
  name: string
  nodes: DevicePowerNode[]
}

export function parseInspectOutput(stdout: string): UsbPowerInspection {
  const raw = inspectOutputSchema.parse(JSON.parse(stdout.trim()))
  // Only nodes whose ids pass the same check the helper uses can become a change.
  const nodes = raw.nodes.filter((n) => isUsbInstanceId(n.instanceId))
  const order = (r: DevicePowerNode['role']): number => POWER_NODE_ROLES.indexOf(r)
  return { name: raw.name, nodes: nodes.sort((a, b) => order(a.role) - order(b.role) || a.instanceId.localeCompare(b.instanceId)) }
}

export function parseReadOutput(stdout: string): boolean | null {
  const s = stdout.trim()
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'none') return null
  throw new Error(`devwatch: unexpected answer while reading the power setting: ${s.slice(0, 120)}`)
}

/** Reads and changes the setting. The real one reads with PowerShell and changes through the helper; safe mode uses a fake. */
export interface UsbPowerBackend {
  inspect(deviceId: string): Promise<UsbPowerInspection>
  /** null: this node has no such setting (or is gone). */
  read(instanceId: string): Promise<boolean | null>
  set(instanceId: string, allowPowerOff: boolean): Promise<{ before: boolean; after: boolean }>
}

export function realUsbPowerBackend(helperSet: (instanceId: string, allowPowerOff: boolean) => Promise<{ before: boolean; after: boolean }>): UsbPowerBackend {
  return {
    inspect: async (deviceId) => parseInspectOutput(await runPowerShell(buildUsbPowerInspectScript(deviceId), 60000)),
    read: async (instanceId) => parseReadOutput(await runPowerShell(buildUsbPowerReadScript(instanceId), 30000)),
    set: (instanceId, allowPowerOff) => helperSet(checkedId(instanceId), allowPowerOff)
  }
}

/** Safe mode and tests: the setting lives in memory; nothing on the PC is read or changed. */
export class FakeUsbPowerBackend implements UsbPowerBackend {
  readonly calls: { instanceId: string; allowPowerOff: boolean }[] = []
  constructor(
    private readonly devices: Record<string, { name: string; nodes: DevicePowerNode[] }>,
    private readonly failSet: (instanceId: string) => boolean = () => false
  ) {}

  private node(instanceId: string): DevicePowerNode | undefined {
    const key = normalizeInstanceId(instanceId)
    for (const d of Object.values(this.devices)) {
      const n = d.nodes.find((x) => normalizeInstanceId(x.instanceId) === key)
      if (n) return n
    }
    return undefined
  }

  async inspect(deviceId: string): Promise<UsbPowerInspection> {
    const d = this.devices[normalizeInstanceId(checkedId(deviceId))]
    if (!d) throw new Error(`The device ${deviceId} is not connected now.`)
    return { name: d.name, nodes: d.nodes.map((n) => ({ ...n })) }
  }

  async read(instanceId: string): Promise<boolean | null> {
    return this.node(checkedId(instanceId))?.allowPowerOff ?? null
  }

  async set(instanceId: string, allowPowerOff: boolean): Promise<{ before: boolean; after: boolean }> {
    checkedId(instanceId)
    this.calls.push({ instanceId, allowPowerOff })
    if (this.failSet(instanceId)) throw new Error('helper: the fake helper refused this device')
    const n = this.node(instanceId)
    if (!n) throw new Error(`The device ${instanceId} has no power-saving setting; nothing was changed.`)
    const before = n.allowPowerOff
    n.allowPowerOff = allowPowerOff
    return { before, after: n.allowPowerOff }
  }
}
