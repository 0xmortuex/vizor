/**
 * corepark: the real Windows access (read with powercfg, write through the admin helper, battery from
 * Win32_Battery) and the in-memory PC that safe mode and the tests use.
 */
import { BOOST_MODES, CPU_SETTING_KEYS, CPU_SETTINGS, SUB_PROCESSOR_GUID, type CpuSettingKey, type CpuWrite, type PowerSide } from '../../shared/corepark'
import { runFile, runPowerShell } from '../exec'
import type { CoreParkOps } from './service'

const hex = (n: number): string => `0x${n.toString(16).padStart(8, '0')}`

/** `write` is the admin helper's `corepark.set`. */
export function realCoreParkOps(write: (scheme: string, values: readonly CpuWrite[]) => Promise<void>): CoreParkOps {
  return {
    readActive: async () => (await runFile('powercfg.exe', ['/qh', 'SCHEME_CURRENT', SUB_PROCESSOR_GUID], 10000)).stdout,
    readScheme: async (scheme) => (await runFile('powercfg.exe', ['/qh', scheme, SUB_PROCESSOR_GUID], 10000)).stdout,
    write,
    hasBattery: async () => {
      const out = (await runPowerShell('@(Get-CimInstance -ClassName Win32_Battery).Count', 15000)).trim()
      const n = Number.parseInt(out, 10)
      if (!Number.isInteger(n) || n < 0) throw new Error(`Win32_Battery returned "${out.slice(0, 80)}"`)
      return n > 0
    }
  }
}

export interface MemoryPlan {
  guid: string
  name: string
  values: Record<CpuSettingKey, Record<PowerSide, number>>
}

/** The Balanced plan's processor values as Windows 11 ships them (a laptop). */
export function balancedPlan(): MemoryPlan {
  return {
    guid: '381b4222-f694-41f0-9685-ff5bb260df2e',
    name: 'Balanced',
    values: {
      minCores: { ac: 10, dc: 10 },
      boostMode: { ac: 2, dc: 2 },
      epp: { ac: 33, dc: 50 },
      minState: { ac: 5, dc: 5 },
      maxState: { ac: 100, dc: 100 }
    }
  }
}

/** `powercfg /qh <scheme> SUB_PROCESSOR` text for a plan, in the shape Windows prints it (English). */
export function renderProcessorQuery(p: MemoryPlan, missing: readonly CpuSettingKey[] = []): string {
  const lines = [`Power Scheme GUID: ${p.guid}  (${p.name})`, `  Subgroup GUID: ${SUB_PROCESSOR_GUID}  (Processor power management)`, '    GUID Alias: SUB_PROCESSOR']
  for (const key of CPU_SETTING_KEYS) {
    if (missing.includes(key)) continue
    const def = CPU_SETTINGS[key]
    lines.push(`    Power Setting GUID: ${def.guid}  (${def.alias})`, `      GUID Alias: ${def.alias}`)
    if (def.kind === 'mode') {
      BOOST_MODES.forEach((m, i) => lines.push(`      Possible Setting Index: ${String(i).padStart(3, '0')}`, `      Possible Setting Friendly Name: ${m}`))
    } else {
      lines.push(`      Minimum Possible Setting: ${hex(0)}`, `      Maximum Possible Setting: ${hex(100)}`, `      Possible Settings increment: ${hex(1)}`, '      Possible Settings units: %')
    }
    lines.push(`    Current AC Power Setting Index: ${hex(p.values[key].ac)}`, `    Current DC Power Setting Index: ${hex(p.values[key].dc)}`, '')
  }
  return lines.join('\r\n')
}

/** A PC in memory: plans with values, one active, every write kept. Nothing on the real PC is touched. */
export class MemoryCoreParkOps implements CoreParkOps {
  readonly plans: MemoryPlan[]
  active: string
  readonly writes: { scheme: string; values: CpuWrite[] }[] = []
  /** Tests: the next write raises this. */
  failNextWrite: Error | null = null
  /** Tests: settings the plans do not have. */
  missing: CpuSettingKey[] = []

  constructor(
    private batteryPresent = true,
    plans: MemoryPlan[] = [balancedPlan()]
  ) {
    this.plans = plans
    this.active = (plans[0] as MemoryPlan).guid
  }

  private plan(guid: string): MemoryPlan {
    const p = this.plans.find((x) => x.guid === guid.toLowerCase())
    if (!p) throw new Error(`The power scheme ${guid} does not exist.`)
    return p
  }

  async readActive(): Promise<string> {
    return renderProcessorQuery(this.plan(this.active), this.missing)
  }

  async readScheme(scheme: string): Promise<string> {
    return renderProcessorQuery(this.plan(scheme), this.missing)
  }

  async write(scheme: string, values: readonly CpuWrite[]): Promise<void> {
    if (this.failNextWrite) {
      const e = this.failNextWrite
      this.failNextWrite = null
      throw e
    }
    const p = this.plan(scheme)
    for (const v of values) p.values[v.key][v.side] = v.value
    this.writes.push({ scheme, values: values.map((v) => ({ ...v })) })
  }

  async hasBattery(): Promise<boolean> {
    return this.batteryPresent
  }
}
