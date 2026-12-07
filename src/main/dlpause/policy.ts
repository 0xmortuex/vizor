/**
 * dlpause: reading and changing ONE registry value, Windows' documented Delivery Optimization policy
 * DOMaxBackgroundDownloadBandwidth (KB/s) under HKLM\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization.
 *
 * Reading works as a normal user. Writing HKLM\SOFTWARE\Policies needs administrator rights, so the change
 * goes through the admin helper's `dlpause.doSet` command (src/helper/handlers.ts), which runs ONLY the
 * script built by `buildDoSetScript`. The key path and value name are constants; the only inputs are a
 * number checked to be a DWORD (or null to remove the value) and a boolean. Nothing else on the PC is touched.
 *
 * The scripts use the .NET registry API on the 64-bit view: `New-Item -Force` on an existing registry key
 * would wipe its other values, and CreateSubKey never does.
 */
import { z } from 'zod'
import { DO_VALUE_NAME, DWORD_MAX, doStateSchema, type DoState } from '../../shared/dlpause'
import { runPowerShell } from '../exec'

const SUBKEY = 'SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization'

function checkedValue(v: number | null): number | null {
  if (v === null) return null
  if (!Number.isInteger(v) || v < 0 || v > DWORD_MAX) throw new Error(`dlpause: refused: ${String(v)} is not a DWORD value`)
  return v
}

/** PowerShell that defines Read-DoState (the value's key, kind and number) on the 64-bit view. */
const READ_FN = [
  "$ErrorActionPreference = 'Stop'",
  `$sub = '${SUBKEY}'`,
  `$name = '${DO_VALUE_NAME}'`,
  "$hk = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)",
  'function Read-DoState {',
  '  $k = $hk.OpenSubKey($sub, $false)',
  "  if ($null -eq $k) { return [pscustomobject]@{ keyExists = $false; kind = 'absent'; value = $null } }",
  '  try {',
  "    if (@($k.GetValueNames()) -notcontains $name) { return [pscustomobject]@{ keyExists = $true; kind = 'absent'; value = $null } }",
  "    if ($k.GetValueKind($name) -ne [Microsoft.Win32.RegistryValueKind]::DWord) { return [pscustomobject]@{ keyExists = $true; kind = 'other'; value = $null } }",
  '    $raw = [int32]$k.GetValue($name, 0, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)',
  "    return [pscustomobject]@{ keyExists = $true; kind = 'dword'; value = [BitConverter]::ToUInt32([BitConverter]::GetBytes($raw), 0) }",
  '  } finally { $k.Close() }',
  '}'
]

/** Read only: the value now and the Windows edition. Prints {"state":{...},"edition":"..."}. */
export function buildDoReadScript(): string {
  return [
    ...READ_FN,
    "$ed = $null; $cv = $hk.OpenSubKey('SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', $false); if ($null -ne $cv) { $ed = [string]$cv.GetValue('EditionID'); $cv.Close() }",
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ state = (Read-DoState); edition = $ed })'
  ].join('\n')
}

/**
 * The ONE thing the admin helper's `dlpause.doSet` runs. `value` = the DWORD to write; null = remove the
 * value (and, with `removeEmptyKey`, the key when it has no values and no subkeys left: a key Vizor created).
 * Prints {"before":{...},"after":{...}}.
 */
export function buildDoSetScript(value: number | null, removeEmptyKey: boolean): string {
  const v = checkedValue(value)
  return [
    ...READ_FN,
    '$before = Read-DoState',
    v === null
      ? [
          'if ($before.keyExists) {',
          '  $k = $hk.OpenSubKey($sub, $true)',
          '  try { if (@($k.GetValueNames()) -contains $name) { $k.DeleteValue($name) } ; $empty = ($k.ValueCount -eq 0 -and $k.SubKeyCount -eq 0) } finally { $k.Close() }',
          `  if (${removeEmptyKey ? '$true' : '$false'} -and $empty) { $hk.DeleteSubKey($sub, $false) }`,
          '}'
        ].join('\n')
      : [
          '$k = $hk.CreateSubKey($sub)',
          `try { $k.SetValue($name, [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]${v}), 0), [Microsoft.Win32.RegistryValueKind]::DWord) } finally { $k.Close() }`
        ].join('\n'),
    '$after = Read-DoState',
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ before = $before; after = $after })'
  ].join('\n')
}

export const doSetCommandSchema = z.object({ value: z.number().int().min(0).max(DWORD_MAX).nullable(), removeEmptyKey: z.boolean() }).strict()

const setOutputSchema = z.object({ before: doStateSchema, after: doStateSchema }).strict()
const readOutputSchema = z.object({ state: doStateSchema, edition: z.string().max(80).nullable() }).strict()

export function parseDoSetOutput(stdout: string): { before: DoState; after: DoState } {
  return setOutputSchema.parse(JSON.parse(stdout.trim()))
}

export function parseDoReadOutput(stdout: string): { state: DoState; edition: string | null } {
  const raw = readOutputSchema.parse(JSON.parse(stdout.trim()))
  return { state: raw.state, edition: raw.edition === '' ? null : raw.edition }
}

/** Reads and changes the value. The real one reads with PowerShell and changes through the helper; tests and safe mode use memory. */
export interface DoPolicyBackend {
  read(): Promise<{ state: DoState; edition: string | null }>
  set(value: number | null, removeEmptyKey: boolean): Promise<{ before: DoState; after: DoState }>
}

export function realDoPolicyBackend(helperSet: (value: number | null, removeEmptyKey: boolean) => Promise<{ before: DoState; after: DoState }>): DoPolicyBackend {
  return {
    read: async () => parseDoReadOutput(await runPowerShell(buildDoReadScript())),
    set: (value, removeEmptyKey) => helperSet(checkedValue(value), removeEmptyKey)
  }
}

/** An in-memory value (tests and safe mode): the real registry is never touched. */
export class MemoryDoPolicy implements DoPolicyBackend {
  sets: { value: number | null; removeEmptyKey: boolean }[] = []
  failSet: string | null = null
  constructor(
    public state: DoState = { keyExists: false, kind: 'absent', value: null },
    public edition: string | null = 'Professional'
  ) {}

  async read(): Promise<{ state: DoState; edition: string | null }> {
    return { state: { ...this.state }, edition: this.edition }
  }

  async set(value: number | null, removeEmptyKey: boolean): Promise<{ before: DoState; after: DoState }> {
    checkedValue(value)
    if (this.failSet) throw new Error(this.failSet)
    this.sets.push({ value, removeEmptyKey })
    const before = { ...this.state }
    if (value !== null) this.state = { keyExists: true, kind: 'dword', value }
    else if (this.state.keyExists) this.state = { keyExists: !removeEmptyKey, kind: 'absent', value: null }
    return { before, after: { ...this.state } }
  }
}
