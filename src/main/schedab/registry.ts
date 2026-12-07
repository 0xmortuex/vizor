/**
 * schedab: reading and changing ONE registry value, Win32PrioritySeparation under
 * HKLM\SYSTEM\CurrentControlSet\Control\PriorityControl.
 *
 * Reading works as a normal user. Writing HKLM\SYSTEM needs administrator rights, so the change goes through
 * the admin helper's `sched.set` command (src/helper/handlers.ts), which runs ONLY the script built by
 * `buildSchedSetScript`. The key path and value name are constants; the only input is a number checked to be a
 * DWORD, or null to remove the value (only ever to put back a PC that had no value). The key is opened, never
 * created: PriorityControl always exists on Windows, and the script refuses when it does not.
 *
 * The scripts use the .NET registry API on the 64-bit view, like dlpause/policy.ts.
 */
import { z } from 'zod'
import { SCHED_DWORD_MAX, SCHED_VALUE_NAME, schedStateSchema, type SchedState } from '../../shared/schedab'
import { runPowerShell } from '../exec'

const SUBKEY = 'SYSTEM\\CurrentControlSet\\Control\\PriorityControl'

export function checkedSchedValue(v: number | null): number | null {
  if (v === null) return null
  if (!Number.isInteger(v) || v < 0 || v > SCHED_DWORD_MAX) throw new Error(`schedab: refused: ${String(v)} is not a DWORD value`)
  return v
}

/** PowerShell that defines Read-SchedState (the value's kind and number) on the 64-bit view. */
const READ_FN = [
  "$ErrorActionPreference = 'Stop'",
  `$sub = '${SUBKEY}'`,
  `$name = '${SCHED_VALUE_NAME}'`,
  '$hk = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)',
  'function Read-SchedState {',
  '  $k = $hk.OpenSubKey($sub, $false)',
  "  if ($null -eq $k) { throw 'The PriorityControl registry key is missing.' }",
  '  try {',
  "    if (@($k.GetValueNames()) -notcontains $name) { return [pscustomobject]@{ kind = 'absent'; value = $null } }",
  "    if ($k.GetValueKind($name) -ne [Microsoft.Win32.RegistryValueKind]::DWord) { return [pscustomobject]@{ kind = 'other'; value = $null } }",
  '    $raw = [int32]$k.GetValue($name, 0, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)',
  "    return [pscustomobject]@{ kind = 'dword'; value = [BitConverter]::ToUInt32([BitConverter]::GetBytes($raw), 0) }",
  '  } finally { $k.Close() }',
  '}'
]

/** Read only: the value now. Prints {"kind":...,"value":...}. */
export function buildSchedReadScript(): string {
  return [...READ_FN, 'ConvertTo-Json -Compress -InputObject (Read-SchedState)'].join('\n')
}

/**
 * The ONE thing the admin helper's `sched.set` runs. `value` = the DWORD to write; null = remove the value.
 * A value of another type is never overwritten. Prints {"before":{...},"after":{...}}.
 */
export function buildSchedSetScript(value: number | null): string {
  const v = checkedSchedValue(value)
  return [
    ...READ_FN,
    '$before = Read-SchedState',
    "if ($before.kind -eq 'other') { throw 'Win32PrioritySeparation holds a value that is not a number; nothing was changed.' }",
    '$k = $hk.OpenSubKey($sub, $true)',
    v === null
      ? 'try { if (@($k.GetValueNames()) -contains $name) { $k.DeleteValue($name) } } finally { $k.Close() }'
      : `try { $k.SetValue($name, [BitConverter]::ToInt32([BitConverter]::GetBytes([uint32]${v}), 0), [Microsoft.Win32.RegistryValueKind]::DWord) } finally { $k.Close() }`,
    '$after = Read-SchedState',
    'ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ before = $before; after = $after })'
  ].join('\n')
}

export const schedSetCommandSchema = z.object({ value: z.number().int().min(0).max(SCHED_DWORD_MAX).nullable() }).strict()

const setOutputSchema = z.object({ before: schedStateSchema, after: schedStateSchema }).strict()

export function parseSchedSetOutput(stdout: string): { before: SchedState; after: SchedState } {
  return setOutputSchema.parse(JSON.parse(stdout.trim()))
}

export function parseSchedReadOutput(stdout: string): SchedState {
  return schedStateSchema.parse(JSON.parse(stdout.trim()))
}

/** Reads and changes the value. The real one reads with PowerShell and changes through the helper; tests and safe mode use memory. */
export interface SchedBackend {
  read(): Promise<SchedState>
  set(value: number | null): Promise<{ before: SchedState; after: SchedState }>
}

export function realSchedBackend(helperSet: (value: number | null) => Promise<{ before: SchedState; after: SchedState }>): SchedBackend {
  return {
    read: async () => parseSchedReadOutput(await runPowerShell(buildSchedReadScript())),
    set: (value) => helperSet(checkedSchedValue(value))
  }
}

/** An in-memory value (tests and safe mode): the real registry is never touched. */
export class MemorySchedBackend implements SchedBackend {
  readonly sets: (number | null)[] = []
  failSet: string | null = null
  failRead: string | null = null
  constructor(public state: SchedState = { kind: 'dword', value: 2 }) {}

  async read(): Promise<SchedState> {
    if (this.failRead) throw new Error(this.failRead)
    return { ...this.state }
  }

  async set(value: number | null): Promise<{ before: SchedState; after: SchedState }> {
    checkedSchedValue(value)
    if (this.failSet) throw new Error(this.failSet)
    if (this.state.kind === 'other') throw new Error('Win32PrioritySeparation holds a value that is not a number; nothing was changed.')
    this.sets.push(value)
    const before = { ...this.state }
    this.state = value === null ? { kind: 'absent', value: null } : { kind: 'dword', value }
    return { before, after: { ...this.state } }
  }
}
