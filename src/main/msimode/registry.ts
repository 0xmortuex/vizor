/**
 * msimode: the PowerShell that reads the PCI devices (as the normal user), and the two fixed scripts the admin
 * helper runs: `msimode.set` (ONE value, MSISupported, of ONE device) and `msimode.restorePoint` (a Windows
 * restore point with a fixed description).
 *
 * The device id is the only input from the app that becomes part of a script; it must pass `isPciInstanceId`
 * (letters, digits, `\ & _` only) and is put into a PowerShell single-quoted string. The builders raise for
 * anything else. The registry is used through the .NET API on the 64-bit view.
 */
import { z } from 'zod'
import { runPowerShell } from '../exec'
import { psQuote } from '../helper/setup'
import {
  DWORD_MAX,
  ENUM_SUBKEY,
  isPciInstanceId,
  MSI_KEY_TAIL,
  MSI_LIMIT_NAME,
  MSI_VALUE_NAME,
  msiValueSchema,
  rawReadSchema,
  RESTORE_POINT_DESCRIPTION,
  restorePointResultSchema,
  type MsiValue,
  type RawPciDevice,
  type RestorePointResult
} from '../../shared/msimode'

export function checkedPciId(id: string): string {
  if (!isPciInstanceId(id)) throw new Error(`msimode: refused: "${String(id).slice(0, 80)}" is not the instance id of a PCI device`)
  return id
}

function checkedWrite(v: number | null): number | null {
  if (v === null) return null
  if (!Number.isInteger(v) || v < 0 || v > DWORD_MAX) throw new Error(`msimode: refused: ${String(v)} is not a DWORD value`)
  return v
}

/** PowerShell that defines Read-Val <key> <name>: {kind, value} of one value (absent / dword / other). */
const READ_VAL_FN = [
  'function Read-Val($k, $n) {',
  "  if ($null -eq $k) { return [pscustomobject]@{ kind = 'absent'; value = $null } }",
  "  if (@($k.GetValueNames()) -notcontains $n) { return [pscustomobject]@{ kind = 'absent'; value = $null } }",
  "  if ($k.GetValueKind($n) -ne [Microsoft.Win32.RegistryValueKind]::DWord) { return [pscustomobject]@{ kind = 'other'; value = $null } }",
  '  $raw = [int32]$k.GetValue($n, 0, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)',
  "  return [pscustomobject]@{ kind = 'dword'; value = [BitConverter]::ToUInt32([BitConverter]::GetBytes($raw), 0) }",
  '}'
]

const OPEN_HKLM = "$hk = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)"

const PROP_KEYS = ['DEVPKEY_PciDevice_BaseClass', 'DEVPKEY_PciDevice_SubClass', 'DEVPKEY_PciDevice_InterruptSupport', 'DEVPKEY_PciDevice_InterruptMessageMaximum']

/**
 * Read only, as the normal user: every present PCI device with its PCI class, interrupt support, the MSI key and
 * values, and its IRQs. Prints {"devices":[...]}.
 */
export function buildReadScript(): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    OPEN_HKLM,
    ...READ_VAL_FN,
    "$devs = @(Get-PnpDevice -PresentOnly | Where-Object { ([string]$_.InstanceId) -like 'PCI\\*' })",
    '$props = @{}',
    'if ($devs.Count -gt 0) {',
    `  foreach ($p in @(Get-PnpDeviceProperty -InstanceId @($devs | ForEach-Object { [string]$_.InstanceId }) -KeyName ${PROP_KEYS.map((k) => `'${k}'`).join(', ')})) {`,
    '    $props[([string]$p.InstanceId).ToUpperInvariant() + \'|\' + [string]$p.KeyName] = $p.Data',
    '  }',
    '}',
    '$irq = @{}',
    'foreach ($a in @(Get-CimInstance -ClassName Win32_PnPAllocatedResource)) {',
    "  if ($a.Antecedent.CimClass.CimClassName -ne 'Win32_IRQResource') { continue }",
    '  $d = ([string]$a.Dependent.DeviceID).ToUpperInvariant()',
    "  if (-not $d.StartsWith('PCI\\')) { continue }",
    '  if (-not $irq.ContainsKey($d)) { $irq[$d] = @() }',
    '  $irq[$d] += [int64]$a.Antecedent.IRQNumber',
    '}',
    'function Num($v) { if ($null -eq $v) { $null } else { [int64]$v } }',
    '$rows = @()',
    'foreach ($dev in $devs) {',
    '  $id = [string]$dev.InstanceId',
    '  $u = $id.ToUpperInvariant()',
    `  $k = $hk.OpenSubKey('${ENUM_SUBKEY}\\' + $id + '\\${MSI_KEY_TAIL}', $false)`,
    '  try {',
    '    $rows += [pscustomobject]@{',
    '      instanceId = $id',
    '      name = $(if ([string]$dev.FriendlyName -ne \'\') { [string]$dev.FriendlyName } else { $null })',
    '      pnpClass = $(if ([string]$dev.Class -ne \'\') { [string]$dev.Class } else { $null })',
    "      baseClass = $(Num ($props[$u + '|DEVPKEY_PciDevice_BaseClass']))",
    "      subClass = $(Num ($props[$u + '|DEVPKEY_PciDevice_SubClass']))",
    "      interruptSupport = $(Num ($props[$u + '|DEVPKEY_PciDevice_InterruptSupport']))",
    "      messageMax = $(Num ($props[$u + '|DEVPKEY_PciDevice_InterruptMessageMaximum']))",
    '      keyExists = ($null -ne $k)',
    `      msiSupported = (Read-Val $k '${MSI_VALUE_NAME}')`,
    `      messageLimit = (Read-Val $k '${MSI_LIMIT_NAME}')`,
    '      irqs = @($(if ($irq.ContainsKey($u)) { $irq[$u] } else { @() }))',
    '    }',
    '  } finally { if ($null -ne $k) { $k.Close() } }',
    '}',
    'ConvertTo-Json -Compress -Depth 5 -InputObject ([pscustomobject]@{ devices = @($rows) })'
  ].join('\n')
}

export function parseReadOutput(stdout: string): RawPciDevice[] {
  const s = stdout.trim()
  if (s === '') throw new Error('msimode: the device list was empty')
  return rawReadSchema.parse(JSON.parse(s)).devices
}

/** Read only: MSISupported of one device now. Prints {"keyExists":bool,"value":{...}}. */
export function buildReadOneScript(instanceId: string): string {
  const id = checkedPciId(instanceId)
  return [
    "$ErrorActionPreference = 'Stop'",
    OPEN_HKLM,
    ...READ_VAL_FN,
    `$id = ${psQuote(id)}`,
    `$k = $hk.OpenSubKey('${ENUM_SUBKEY}\\' + $id + '\\${MSI_KEY_TAIL}', $false)`,
    `try { $v = Read-Val $k '${MSI_VALUE_NAME}' } finally { if ($null -ne $k) { $k.Close() } }`,
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ keyExists = ($null -ne $k); value = $v })'
  ].join('\n')
}

const readOneSchema = z.object({ keyExists: z.boolean(), value: msiValueSchema }).strict()

export function parseReadOneOutput(stdout: string): { keyExists: boolean; value: MsiValue } {
  return readOneSchema.parse(JSON.parse(stdout.trim()))
}

/**
 * The ONE thing the admin helper's `msimode.set` runs: write (or, with null, delete) MSISupported of ONE PCI
 * device, then read it back. Prints {"before":{...},"after":{...}}. It changes nothing and raises when:
 * the MessageSignaledInterruptProperties key does not exist (it is never created), the value has another type,
 * the device is a storage controller, or a non-zero value is asked for hardware without MSI / MSI-X.
 */
export function buildSetScript(instanceId: string, value: number | null): string {
  const id = checkedPciId(instanceId)
  const v = checkedWrite(value)
  return [
    "$ErrorActionPreference = 'Stop'",
    OPEN_HKLM,
    ...READ_VAL_FN,
    `$id = ${psQuote(id)}`,
    `$sub = '${ENUM_SUBKEY}\\' + $id + '\\${MSI_KEY_TAIL}'`,
    `$name = '${MSI_VALUE_NAME}'`,
    "$bc = (Get-PnpDeviceProperty -InstanceId $id -KeyName 'DEVPKEY_PciDevice_BaseClass').Data",
    "if ($null -ne $bc -and [int]$bc -eq 1) { throw ('The device ' + $id + ' is a storage controller; Vizor does not change its interrupt mode. Nothing was changed.') }",
    v !== null && v !== 0
      ? [
          "$sup = (Get-PnpDeviceProperty -InstanceId $id -KeyName 'DEVPKEY_PciDevice_InterruptSupport').Data",
          "if ($null -eq $sup -or ([int64]$sup -band 6) -eq 0) { throw ('The device ' + $id + ' does not report MSI support. Nothing was changed.') }"
        ].join('\n')
      : '',
    '$k = $hk.OpenSubKey($sub, $true)',
    "if ($null -eq $k) { throw ('The driver of ' + $id + ' did not install the MSI settings key. Nothing was changed.') }",
    'try {',
    '  $before = Read-Val $k $name',
    "  if ($before.kind -eq 'other') { throw ('MSISupported of ' + $id + ' is not a number. Nothing was changed.') }",
    v === null
      ? "  if ($before.kind -ne 'absent') { $k.DeleteValue($name) }"
      : `  $k.SetValue($name, [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]${v}), 0), [Microsoft.Win32.RegistryValueKind]::DWord)`,
    '} finally { $k.Close() }',
    '$k = $hk.OpenSubKey($sub, $false)',
    'try { $after = Read-Val $k $name } finally { if ($null -ne $k) { $k.Close() } }',
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ before = $before; after = $after })'
  ]
    .filter((l) => l !== '')
    .join('\n')
}

export const msiSetCommandSchema = z.object({ instanceId: z.string(), value: z.number().int().min(0).max(DWORD_MAX).nullable() }).strict()

const setOutputSchema = z.object({ before: msiValueSchema, after: msiValueSchema }).strict()

export function parseSetOutput(stdout: string): { before: MsiValue; after: MsiValue } {
  return setOutputSchema.parse(JSON.parse(stdout.trim()))
}

/**
 * The ONE thing the admin helper's `msimode.restorePoint` runs: ask Windows for a restore point with a fixed
 * description, then say whether a new one exists. Windows makes at most one a day and only warns otherwise; the
 * app decides from the answer (see acceptRestorePoint). Raises when System Restore is off or fails.
 */
export function buildRestorePointScript(): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    'function Newest { $all = @(Get-ComputerRestorePoint | Sort-Object -Property SequenceNumber); if ($all.Count -eq 0) { return $null }; return $all[$all.Count - 1] }',
    '$old = Newest',
    '$oldSeq = $(if ($null -eq $old) { -1 } else { [int64]$old.SequenceNumber })',
    '$warn = @()',
    `Checkpoint-Computer -Description ${psQuote(RESTORE_POINT_DESCRIPTION)} -RestorePointType 'MODIFY_SETTINGS' -WarningVariable warn -WarningAction SilentlyContinue`,
    '$new = Newest',
    '$newest = $null',
    'if ($null -ne $new) { $newest = [pscustomobject]@{ at = ([Management.ManagementDateTimeConverter]::ToDateTime([string]$new.CreationTime)).ToUniversalTime().ToString(\'o\'); description = [string]$new.Description; sequence = [int64]$new.SequenceNumber } }',
    '$created = ($null -ne $new -and [int64]$new.SequenceNumber -gt $oldSeq)',
    "$w = (@($warn) | ForEach-Object { [string]$_ }) -join ' '",
    'if ($w.Length -gt 600) { $w = $w.Substring(0, 600) }',
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ created = $created; newest = $newest; warning = $w })'
  ].join('\n')
}

export function parseRestorePointOutput(stdout: string): RestorePointResult {
  return restorePointResultSchema.parse(JSON.parse(stdout.trim()))
}

// ---- backends -----------------------------------------------------------------------------------------------

/** Reads and changes. The real one reads with PowerShell and changes through the helper; safe mode and tests use memory. */
export interface MsiBackend {
  list(): Promise<RawPciDevice[]>
  readOne(instanceId: string): Promise<{ keyExists: boolean; value: MsiValue }>
  set(instanceId: string, value: number | null): Promise<{ before: MsiValue; after: MsiValue }>
  restorePoint(): Promise<RestorePointResult>
}

export interface MsiHelperCalls {
  set: (instanceId: string, value: number | null) => Promise<{ before: MsiValue; after: MsiValue }>
  restorePoint: () => Promise<RestorePointResult>
}

export function realMsiBackend(helper: MsiHelperCalls): MsiBackend {
  return {
    list: async () => parseReadOutput(await runPowerShell(buildReadScript(), 90_000)),
    readOne: async (instanceId) => parseReadOneOutput(await runPowerShell(buildReadOneScript(instanceId), 30_000)),
    set: (instanceId, value) => helper.set(checkedPciId(instanceId), checkedWrite(value)),
    restorePoint: () => helper.restorePoint()
  }
}

/** In memory (safe mode and tests): the real registry and System Restore are never touched. */
export class MemoryMsiBackend implements MsiBackend {
  readonly sets: { instanceId: string; value: number | null }[] = []
  restorePoints = 0
  failSet: string | null = null
  failRestorePoint: string | null = null
  /** What the next restorePoint() answers; default: a new one now. */
  restorePointAnswer: ((now: Date) => RestorePointResult) | null = null
  /** Set to make set() report a value it did not write (a write that did not take). */
  lieAfterSet = false

  constructor(
    public devices: RawPciDevice[],
    private readonly now: () => Date = () => new Date()
  ) {}

  private find(instanceId: string): RawPciDevice {
    const d = this.devices.find((x) => x.instanceId.toUpperCase() === instanceId.toUpperCase())
    if (!d) throw new Error(`The device ${instanceId} was not found.`)
    return d
  }

  async list(): Promise<RawPciDevice[]> {
    return this.devices.map((d) => ({ ...d, msiSupported: { ...d.msiSupported }, messageLimit: { ...d.messageLimit }, irqs: [...d.irqs] }))
  }

  async readOne(instanceId: string): Promise<{ keyExists: boolean; value: MsiValue }> {
    const d = this.find(checkedPciId(instanceId))
    return { keyExists: d.keyExists, value: { ...d.msiSupported } }
  }

  async set(instanceId: string, value: number | null): Promise<{ before: MsiValue; after: MsiValue }> {
    checkedPciId(instanceId)
    checkedWrite(value)
    if (this.failSet) throw new Error(this.failSet)
    const d = this.find(instanceId)
    if (d.baseClass === 1) throw new Error(`The device ${instanceId} is a storage controller; Vizor does not change its interrupt mode. Nothing was changed.`)
    if (!d.keyExists) throw new Error(`The driver of ${instanceId} did not install the MSI settings key. Nothing was changed.`)
    if (d.msiSupported.kind === 'other') throw new Error(`MSISupported of ${instanceId} is not a number. Nothing was changed.`)
    if (value !== null && value !== 0 && ((d.interruptSupport ?? 0) & 6) === 0) throw new Error(`The device ${instanceId} does not report MSI support. Nothing was changed.`)
    this.sets.push({ instanceId, value })
    const before = { ...d.msiSupported }
    if (!this.lieAfterSet) d.msiSupported = value === null ? { kind: 'absent', value: null } : { kind: 'dword', value }
    return { before, after: { ...d.msiSupported } }
  }

  async restorePoint(): Promise<RestorePointResult> {
    if (this.failRestorePoint) throw new Error(this.failRestorePoint)
    const now = this.now()
    if (this.restorePointAnswer) return this.restorePointAnswer(now)
    this.restorePoints++
    return { created: true, newest: { at: now.toISOString(), description: RESTORE_POINT_DESCRIPTION, sequence: 100 + this.restorePoints }, warning: '' }
  }
}
