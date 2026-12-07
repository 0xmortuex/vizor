/**
 * corepark: CPU core parking, boost and energy preference as one step of a game profile, with separate
 * values for the charger (AC) and the battery (DC).
 *
 * The five settings live in the processor subgroup (SUB_PROCESSOR) of a Windows power plan. Most of them
 * are hidden: `powercfg /q` leaves them out, `powercfg /qh` lists them. Writing a hidden setting with
 * `powercfg /setacvalueindex` / `/setdcvalueindex` works without unhiding it, so Vizor never changes the
 * `-attributes` of a setting (that would need admin rights and a second thing to put back).
 *
 * The step is applied to the plan that is ACTIVE when the game starts, after the game's boost (which may
 * switch the plan), and the exact values before are put back when the game ends. Only the settings and
 * sides the profile chooses are touched; on a PC without a battery the DC values are left alone.
 *
 * Pure module (schemas, tables, wording codes): the main process and the renderer use the same code.
 */
import { z } from 'zod'

export const COREPARK_FILE = 'corepark.json'
export const COREPARK_FILE_VERSION = 1

/** The processor power management subgroup (alias SUB_PROCESSOR). */
export const SUB_PROCESSOR_GUID = '54533251-82be-4824-96c1-47b60b740d00'

/** In the order they are written and shown. */
export const CPU_SETTING_KEYS = ['minCores', 'boostMode', 'epp', 'minState', 'maxState'] as const
export type CpuSettingKey = (typeof CPU_SETTING_KEYS)[number]

export const POWER_SIDES = ['ac', 'dc'] as const
export type PowerSide = (typeof POWER_SIDES)[number]

export interface CpuSettingDef {
  /** powercfg's alias, for the Debug view and the log. */
  alias: string
  guid: string
  /** percent = 0..100; mode = one of BOOST_MODES. */
  kind: 'percent' | 'mode'
  /** Short fixed word in the wording code (never translated: the change journal compares it). */
  code: string
}

export const CPU_SETTINGS: Record<CpuSettingKey, CpuSettingDef> = {
  minCores: { alias: 'CPMINCORES', guid: '0cc5b647-c1df-4637-891a-dec35c318583', kind: 'percent', code: 'parking' },
  boostMode: { alias: 'PERFBOOSTMODE', guid: 'be337238-0d82-4146-a960-4f3749d470c7', kind: 'mode', code: 'boost' },
  epp: { alias: 'PERFEPP', guid: '36687f9e-e3a5-4dbf-b1dc-15eb381c6863', kind: 'percent', code: 'epp' },
  minState: { alias: 'PROCTHROTTLEMIN', guid: '893dee8e-2bef-41e0-89c6-b55d0929964c', kind: 'percent', code: 'min' },
  maxState: { alias: 'PROCTHROTTLEMAX', guid: 'bc5038f7-23e0-4960-96da-33abaf5935ec', kind: 'percent', code: 'max' }
}

/** PERFBOOSTMODE's values, by index (Windows' own list). */
export const BOOST_MODES = ['disabled', 'enabled', 'aggressive', 'efficientEnabled', 'efficientAggressive', 'aggressiveAtGuaranteed', 'efficientAggressiveAtGuaranteed'] as const
export type BoostModeName = (typeof BOOST_MODES)[number]

/**
 * Core parking presets (CPMINCORES, the share of cores that always stays unparked). "Default" is not a
 * value: it leaves the plan's own value alone.
 */
export const CORE_PARKING_PRESETS = { off: 100, aggressive: 10 } as const
export type CoreParkingPreset = keyof typeof CORE_PARKING_PRESETS | 'default'

export function coreParkingPresetOf(v: number | null): CoreParkingPreset | 'custom' {
  if (v === null) return 'default'
  if (v === CORE_PARKING_PRESETS.off) return 'off'
  if (v === CORE_PARKING_PRESETS.aggressive) return 'aggressive'
  return 'custom'
}

const percent = z.number().int().min(0).max(100)

/** One side's values. null = leave the plan's value as it is. */
export const cpuValuesSchema = z
  .object({
    minCores: percent.nullable(),
    boostMode: z.number().int().min(0).max(BOOST_MODES.length - 1).nullable(),
    epp: percent.nullable(),
    minState: percent.nullable(),
    maxState: percent.nullable()
  })
  .strict()
  .refine((v) => v.minState === null || v.maxState === null || v.minState <= v.maxState, { message: 'the minimum processor state cannot be above the maximum' })
export type CpuValues = z.infer<typeof cpuValuesSchema>

export const CPU_PRESET_IDS = ['max', 'cool'] as const
export type CpuPresetId = (typeof CPU_PRESET_IDS)[number]

/** A game's CPU choice. `preset` says where the values came from (Basic's choice), `custom` = set in Advanced. */
export const profileCpuSchema = z
  .object({
    preset: z.enum([...CPU_PRESET_IDS, 'custom']),
    ac: cpuValuesSchema,
    dc: cpuValuesSchema
  })
  .strict()
  .refine((c) => POWER_SIDES.some((s) => CPU_SETTING_KEYS.some((k) => c[s][k] !== null)), { message: 'a CPU choice sets at least one value' })
export type ProfileCpu = z.infer<typeof profileCpuSchema>

export const EMPTY_CPU_VALUES: CpuValues = { minCores: null, boostMode: null, epp: null, minState: null, maxState: null }

/**
 * Basic's two choices.
 * - Max performance: no parking, aggressive boost, energy preference 0 (performance), full processor state. On
 *   battery the minimum processor state is left as it is, so a laptop does not hold its top clock while idle.
 * - Balanced cool: parking left alone, "efficient enabled" boost, energy preference 50 (70 on battery), minimum
 *   processor state 5% so the CPU can clock down between frames.
 */
export const CPU_PRESETS: Record<CpuPresetId, { ac: CpuValues; dc: CpuValues }> = {
  max: {
    ac: { minCores: 100, boostMode: 2, epp: 0, minState: 100, maxState: 100 },
    dc: { minCores: 100, boostMode: 2, epp: 0, minState: null, maxState: 100 }
  },
  cool: {
    ac: { minCores: null, boostMode: 3, epp: 50, minState: 5, maxState: null },
    dc: { minCores: null, boostMode: 3, epp: 70, minState: 5, maxState: null }
  }
}

export function cpuFromPreset(id: CpuPresetId): ProfileCpu {
  const p = CPU_PRESETS[id]
  return { preset: id, ac: { ...p.ac }, dc: { ...p.dc } }
}

/** One value to write: a setting, a side and the number. */
export interface CpuWrite {
  key: CpuSettingKey
  side: PowerSide
  value: number
}

export const cpuWriteSchema = z
  .object({ key: z.enum(CPU_SETTING_KEYS), side: z.enum(POWER_SIDES), value: z.number().int().min(0).max(100) })
  .strict()
  .refine((w) => CPU_SETTINGS[w.key].kind === 'percent' || w.value < BOOST_MODES.length, { message: 'not a boost mode' })

/** The chosen values, in a fixed order (AC first, then the settings in table order). `withDc` = the PC has a battery. */
export function chosenWrites(c: ProfileCpu, withDc: boolean): CpuWrite[] {
  const out: CpuWrite[] = []
  for (const side of POWER_SIDES) {
    if (side === 'dc' && !withDc) continue
    for (const key of CPU_SETTING_KEYS) {
      const value = c[side][key]
      if (value !== null) out.push({ key, side, value })
    }
  }
  return out
}

/**
 * A list of values as a fixed code: "AC parking 100, boost 2, epp 0; DC epp 70". Kept in the change journal
 * and compared with what is read back, so it is never translated. Entries keep the order they come in.
 */
export function cpuCode(entries: readonly CpuWrite[]): string {
  if (entries.length === 0) return 'cpu unchanged'
  const parts: string[] = []
  for (const side of POWER_SIDES) {
    const mine = entries.filter((e) => e.side === side)
    if (mine.length > 0) parts.push(`${side.toUpperCase()} ${mine.map((e) => `${CPU_SETTINGS[e.key].code} ${e.value}`).join(', ')}`)
  }
  return parts.join('; ').slice(0, 200)
}

/** The code of a profile's choice, for the profile step's "after" when the battery is not known (both sides). */
export function cpuWantedCode(c: ProfileCpu): string {
  return cpuCode(chosenWrites(c, true))
}

// ---- what is on (game-profiles.json's step token, and corepark.json's crash record) -----------------------

export const cpuChangeSchema = z
  .object({ key: z.enum(CPU_SETTING_KEYS), side: z.enum(POWER_SIDES), before: z.number().int().min(0).max(100), after: z.number().int().min(0).max(100) })
  .strict()
export type CpuChange = z.infer<typeof cpuChangeSchema>

/** Enough to put exactly these values back on exactly this plan, after a crash too. */
export const cpuTokenSchema = z
  .object({
    scheme: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    changes: z.array(cpuChangeSchema).min(1).max(CPU_SETTING_KEYS.length * POWER_SIDES.length)
  })
  .strict()
export type CpuToken = z.infer<typeof cpuTokenSchema>

export const coreParkFileSchema = z
  .object({
    version: z.literal(COREPARK_FILE_VERSION),
    /**
     * Written BEFORE the values are changed and removed when they are put back. Still here at start-up while
     * no game profile lists a CPU step = the app stopped in the middle of a change: the values go back then.
     */
    applied: z.object({ token: cpuTokenSchema, gameName: z.string().max(80), at: z.string().max(40) }).strict().nullable()
  })
  .strict()
export type CoreParkFile = z.infer<typeof coreParkFileSchema>

export function createDefaultCoreParkFile(): CoreParkFile {
  return { version: COREPARK_FILE_VERSION, applied: null }
}

// ---- what the page reads -----------------------------------------------------------------------------

export interface CpuSettingRow {
  key: CpuSettingKey
  alias: string
  guid: string
  /** null = the active plan has no such setting on this PC. */
  ac: number | null
  dc: number | null
  /** Range from powercfg (percent settings) or the indexes it lists (the boost mode). */
  min: number | null
  max: number | null
  options: number[]
}

export interface CoreParkState {
  /** The PC has a battery: the page shows the DC (battery) column. */
  battery: boolean
  /** The active plan, or null when it could not be read. */
  scheme: { guid: string; name: string } | null
  rows: CpuSettingRow[]
  /** Why the values could not be read, or null. */
  problem: string | null
  /** A change the last run left on, waiting to be put back (shown in Debug). */
  leftover: { gameName: string; at: string; code: string } | null
  safeMode: boolean
}
