/**
 * corepark: reading the processor settings of a power plan and the powercfg arguments that write them.
 *
 * Reading: `powercfg /qh <scheme> SUB_PROCESSOR` (no admin). `/qh` and not `/q`: core parking, the boost
 * mode and the energy preference are hidden settings, which `/q` leaves out. The parser only relies on
 * GUIDs, `0x` hex numbers and three-digit option indexes, so the language of Windows does not matter.
 *
 * Writing: `powercfg /setacvalueindex` / `/setdcvalueindex <scheme> <subgroup> <setting> <value>` for each
 * value, then `powercfg /setactive SCHEME_CURRENT` so the active plan takes the new values (it re-applies
 * the plan in use and never switches to another one). These run in the admin helper (`corepark.set`).
 * Hidden settings are written as they are: their `-attributes` are never changed.
 */
import { CPU_SETTING_KEYS, CPU_SETTINGS, SUB_PROCESSOR_GUID, type CpuSettingKey, type CpuWrite } from '../../shared/corepark'

const GUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i

export interface ParsedSetting {
  guid: string
  ac: number
  dc: number
  /** Range of a value setting ("Minimum/Maximum Possible Setting"), null for a list setting. */
  min: number | null
  max: number | null
  /** The indexes a list setting offers ("Possible Setting Index: 000"), empty for a value setting. */
  options: number[]
}

export interface ParsedProcessorQuery {
  scheme: { guid: string; name: string }
  /** By setting GUID (lower case). */
  settings: Map<string, ParsedSetting>
}

/**
 * Parse `powercfg /qh <scheme> SUB_PROCESSOR`. The first GUID is the plan, the subgroup GUID is skipped,
 * every other GUID starts a setting. In a setting block the LAST two `0x` numbers are the AC and the DC
 * value; a value setting lists its minimum, maximum and increment before them.
 */
export function parseProcessorQuery(text: string): ParsedProcessorQuery {
  let scheme: { guid: string; name: string } | null = null
  const settings = new Map<string, ParsedSetting>()
  let cur: { guid: string; hex: number[]; options: number[] } | null = null
  const close = (): void => {
    if (!cur) return
    // A list setting has AC and DC; a value setting has minimum, maximum, increment, AC and DC. Anything else is not trusted.
    if (cur.hex.length !== 2 && cur.hex.length !== 5) throw new Error(`powercfg did not list the values of setting ${cur.guid} as expected`)
    const ac = cur.hex[cur.hex.length - 2] as number
    const dc = cur.hex[cur.hex.length - 1] as number
    const ranged = cur.hex.length === 5
    settings.set(cur.guid, { guid: cur.guid, ac, dc, min: ranged ? (cur.hex[0] as number) : null, max: ranged ? (cur.hex[1] as number) : null, options: cur.options })
    cur = null
  }
  for (const line of text.split(/\r?\n/)) {
    const g = GUID.exec(line)
    if (g) {
      const guid = (g[1] as string).toLowerCase()
      if (!scheme) {
        const name = /\((.+)\)\s*$/.exec(line)
        scheme = { guid, name: name ? (name[1] as string) : guid }
        continue
      }
      if (guid === SUB_PROCESSOR_GUID) continue
      close()
      cur = { guid, hex: [], options: [] }
      continue
    }
    if (!cur) continue
    const hex = /:\s*0x([0-9a-f]+)\s*$/i.exec(line)
    if (hex) {
      cur.hex.push(Number.parseInt(hex[1] as string, 16))
      continue
    }
    const opt = /:\s*(\d{3})\s*$/.exec(line)
    if (opt) cur.options.push(Number.parseInt(opt[1] as string, 10))
  }
  close()
  if (!scheme) throw new Error('powercfg did not name a power plan')
  return { scheme, settings }
}

/** The value now of one of Vizor's settings, or null when the plan does not have it. */
export function settingOf(q: ParsedProcessorQuery, key: CpuSettingKey): ParsedSetting | null {
  return q.settings.get(CPU_SETTINGS[key].guid) ?? null
}

/** Why a value cannot be written on this PC, or null when it can. */
export function refuseValue(q: ParsedProcessorQuery, w: CpuWrite): 'missing' | 'range' | null {
  const s = settingOf(q, w.key)
  if (!s) return 'missing'
  if (CPU_SETTINGS[w.key].kind === 'mode') return s.options.length > 0 && !s.options.includes(w.value) ? 'range' : null
  if (s.min !== null && w.value < s.min) return 'range'
  if (s.max !== null && w.value > s.max) return 'range'
  return null
}

const SCHEME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The powercfg argument lists of one `corepark.set`: each value, then the re-activation of the plan in use. */
export function buildCoreParkArgs(scheme: string, values: readonly CpuWrite[]): string[][] {
  if (!SCHEME_RE.test(scheme)) throw new Error('corepark: refused: not a power plan GUID')
  if (values.length === 0) throw new Error('corepark: refused: nothing to write')
  const out: string[][] = []
  for (const v of values) {
    if (!CPU_SETTING_KEYS.includes(v.key)) throw new Error('corepark: refused: unknown setting')
    if (!Number.isInteger(v.value) || v.value < 0 || v.value > 100) throw new Error('corepark: refused: value out of range')
    out.push([v.side === 'ac' ? '/setacvalueindex' : '/setdcvalueindex', scheme.toLowerCase(), SUB_PROCESSOR_GUID, CPU_SETTINGS[v.key].guid, String(v.value)])
  }
  out.push(['/setactive', 'SCHEME_CURRENT'])
  return out
}
