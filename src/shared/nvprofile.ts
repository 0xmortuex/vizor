/**
 * nvprofile: per-game NVIDIA driver settings (driver profiles, "DRS"), like NVIDIA Profile Inspector.
 *
 * What Vizor changes, and only this: a fixed list of settings in the NVIDIA driver profile of one game
 * (found by its .exe name; a user profile named "Vizor - <exe>" is created when the driver has none), and
 * one global setting (shader cache size) in the driver's Base Profile. Every change is written to the
 * change journal first and can be undone to the exact earlier state: a value that was not set in the
 * profile is deleted again (NvAPI_DRS_DeleteProfileSetting, which also brings back NVIDIA's own predefined
 * value), a value someone had set is written back. NVIDIA's predefined values are never edited except by
 * overriding one setting, and no profile is ever deleted.
 *
 * Setting ids come from NvApiDriverSettings.h in NVIDIA's NVAPI SDK (MIT, github.com/NVIDIA/nvapi):
 *   PRERENDERLIMIT_ID 0x007BA09E, FRL_FPS_ID 0x10835002, PREFERRED_PSTATE_ID 0x1057EB71,
 *   QUALITY_ENHANCEMENTS_ID 0x00CE2691, VSYNCMODE_ID 0x00A879CF, PS_SHADERDISKCACHE_MAX_SIZE_ID 0x00AC8497,
 *   with the value constants of the same header (EValues_*).
 * Not in the public header (undocumented by NVIDIA, so "unofficial"): the ids below are the ones NVIDIA
 * Profile Inspector's CustomSettingNames.xml uses (MIT, github.com/Orbmu2k/nvidiaProfileInspector,
 * nvidiaProfileInspector/CustomSettingNames.xml, read 2026-12-07):
 *   "Ultra Low Latency - Enabled"   0x10835000 (0 Off, 1 On)
 *   "Ultra Low Latency - CPL State" 0x0005F543 (0 Off, 1 On, 2 Ultra; what the NVIDIA Control Panel shows)
 *   "rBAR - Enable"                 0x000F00BA (0 Disabled, 1 Enabled)
 *   "rBAR - Size Limit"             0x000F00FF (QWORD, bytes; 1 GB is NVIDIA's usual value for whitelisted games)
 *
 * Shapes, schemas and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'
import type { DetailLevel } from './levels'
import { exeNameSchema } from './schemas'

// ---- setting ids ------------------------------------------------------------------------------------

export const NV_ID = {
  /** PRERENDERLIMIT_ID "Maximum pre-rendered frames" (0 = the 3D application decides). */
  PRERENDER_LIMIT: 0x007ba09e,
  /** Unofficial (Profile Inspector): "Ultra Low Latency - Enabled". */
  ULL_ENABLED: 0x10835000,
  /** Unofficial (Profile Inspector): "Ultra Low Latency - CPL State". */
  ULL_CPL_STATE: 0x0005f543,
  /** FRL_FPS_ID "Frame Rate Limiter" (0 = off, max 0x3FF). */
  FRL_FPS: 0x10835002,
  /** PREFERRED_PSTATE_ID "Power management mode". */
  PREFERRED_PSTATE: 0x1057eb71,
  /** QUALITY_ENHANCEMENTS_ID "Texture filtering - Quality". */
  QUALITY_ENHANCEMENTS: 0x00ce2691,
  /** VSYNCMODE_ID "Vertical Sync". */
  VSYNCMODE: 0x00a879cf,
  /** PS_SHADERDISKCACHE_MAX_SIZE_ID "Shader disk cache maximum size" (MB; 0xFFFFFFFF unlimited). */
  SHADER_CACHE_SIZE: 0x00ac8497,
  /** Unofficial (Profile Inspector): "rBAR - Enable". */
  RBAR_ENABLE: 0x000f00ba,
  /** Unofficial (Profile Inspector): "rBAR - Size Limit" (QWORD, bytes). */
  RBAR_SIZE_LIMIT: 0x000f00ff
} as const

/** The English names of the ids (Debug and the journal). */
export const NV_ID_NAMES: Record<number, string> = {
  [NV_ID.PRERENDER_LIMIT]: 'Maximum pre-rendered frames',
  [NV_ID.ULL_ENABLED]: 'Ultra Low Latency - Enabled',
  [NV_ID.ULL_CPL_STATE]: 'Ultra Low Latency - CPL State',
  [NV_ID.FRL_FPS]: 'Frame Rate Limiter',
  [NV_ID.PREFERRED_PSTATE]: 'Power management mode',
  [NV_ID.QUALITY_ENHANCEMENTS]: 'Texture filtering - Quality',
  [NV_ID.VSYNCMODE]: 'Vertical Sync',
  [NV_ID.SHADER_CACHE_SIZE]: 'Shader disk cache maximum size',
  [NV_ID.RBAR_ENABLE]: 'rBAR - Enable',
  [NV_ID.RBAR_SIZE_LIMIT]: 'rBAR - Size Limit'
}

/** VSYNCMODE values (EValues_VSYNCMODE). */
export const VSYNC = { APP: 0x60925292, OFF: 0x08416747, ON: 0x47814940, FAST: 0x18888888, HALF: 0x32610244, THIRD: 0x71271021, QUARTER: 0x13245256 } as const
/** QUALITY_ENHANCEMENTS values (EValues_QUALITY_ENHANCEMENTS). */
export const TEXTURE = { HIGH_QUALITY: 0xfffffff6, QUALITY: 0, PERFORMANCE: 0x0a, HIGH_PERFORMANCE: 0x14 } as const
/** PREFERRED_PSTATE values (EValues_PREFERRED_PSTATE). */
export const PSTATE = { ADAPTIVE: 0, PREFER_MAX: 1, DRIVER_CONTROLLED: 2, CONSISTENT: 3, PREFER_MIN: 4, OPTIMAL: 5 } as const

export const FRL_MAX = 0x3ff
export const DWORD_MAX = 0xffffffff
const GB = 1024 * 1024 * 1024

// ---- groups (one control and one journal entry each) -----------------------------------------------

export const NV_GROUPS = ['lowLatency', 'fpsCap', 'power', 'texture', 'vsync', 'shaderCache', 'rbar', 'rbarSize'] as const
export type NvGroup = (typeof NV_GROUPS)[number]

/** app: the game's own driver profile; base: the driver's Base Profile (global). */
export const NV_SCOPES = ['app', 'base'] as const
export type NvScope = (typeof NV_SCOPES)[number]

export type NvValueType = 'dword' | 'qword'

export interface NvGroupDef {
  group: NvGroup
  scope: NvScope
  /** The settings written together (Low latency mode is three). */
  ids: readonly number[]
  type: NvValueType
  min: DetailLevel
  /** Uses ids NVIDIA does not document. */
  unofficial: boolean
  /** The choices offered, by key; null for fpsCap (a number). */
  choices: readonly string[] | null
}

const LOW_LATENCY_CHOICES = ['off', 'on', 'ultra'] as const
export type LowLatencyChoice = (typeof LOW_LATENCY_CHOICES)[number]
/** NVIDIA Control Panel's Low Latency Mode as three settings: pre-rendered frames, ULL enabled, ULL CPL state. */
export const LOW_LATENCY_VALUES: Record<LowLatencyChoice, [number, number, number]> = {
  off: [0, 0, 0],
  on: [1, 0, 1],
  ultra: [1, 1, 2]
}

export const SHADER_CACHE_MB = [0, 128, 256, 512, 1024, 4096, 5120, 10240, 102400, DWORD_MAX] as const
export const RBAR_SIZES = [GB, 1.5 * GB, 2 * GB, 4 * GB, 8 * GB, 16 * GB, 32 * GB] as const

export const NV_GROUP_DEFS: Record<NvGroup, NvGroupDef> = {
  lowLatency: { group: 'lowLatency', scope: 'app', ids: [NV_ID.PRERENDER_LIMIT, NV_ID.ULL_ENABLED, NV_ID.ULL_CPL_STATE], type: 'dword', min: 'basic', unofficial: false, choices: LOW_LATENCY_CHOICES },
  fpsCap: { group: 'fpsCap', scope: 'app', ids: [NV_ID.FRL_FPS], type: 'dword', min: 'basic', unofficial: false, choices: null },
  power: { group: 'power', scope: 'app', ids: [NV_ID.PREFERRED_PSTATE], type: 'dword', min: 'advanced', unofficial: false, choices: [PSTATE.OPTIMAL, PSTATE.ADAPTIVE, PSTATE.PREFER_MAX].map(String) },
  texture: {
    group: 'texture',
    scope: 'app',
    ids: [NV_ID.QUALITY_ENHANCEMENTS],
    type: 'dword',
    min: 'advanced',
    unofficial: false,
    choices: [TEXTURE.HIGH_QUALITY, TEXTURE.QUALITY, TEXTURE.PERFORMANCE, TEXTURE.HIGH_PERFORMANCE].map(String)
  },
  vsync: { group: 'vsync', scope: 'app', ids: [NV_ID.VSYNCMODE], type: 'dword', min: 'advanced', unofficial: false, choices: [VSYNC.APP, VSYNC.OFF, VSYNC.ON, VSYNC.FAST].map(String) },
  shaderCache: { group: 'shaderCache', scope: 'base', ids: [NV_ID.SHADER_CACHE_SIZE], type: 'dword', min: 'advanced', unofficial: false, choices: SHADER_CACHE_MB.map(String) },
  rbar: { group: 'rbar', scope: 'app', ids: [NV_ID.RBAR_ENABLE], type: 'dword', min: 'advanced', unofficial: true, choices: ['0', '1'] },
  rbarSize: { group: 'rbarSize', scope: 'app', ids: [NV_ID.RBAR_SIZE_LIMIT], type: 'qword', min: 'advanced', unofficial: true, choices: RBAR_SIZES.map(String) }
}

/** Every id Vizor may write, per scope. The admin helper refuses any other. */
export function allowedIds(scope: NvScope): Set<number> {
  return new Set(NV_GROUPS.filter((g) => NV_GROUP_DEFS[g].scope === scope).flatMap((g) => NV_GROUP_DEFS[g].ids))
}

// ---- values and states as read from the driver -------------------------------------------------------

export const nvValueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dword'), value: z.number().int().min(0).max(DWORD_MAX) }).strict(),
  z.object({ type: z.literal('qword'), value: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict(),
  /** A binary, string or float value (or a QWORD too big for a number): shown, never written back. */
  z.object({ type: z.literal('other'), typeCode: z.number().int() }).strict()
])
export type NvValue = z.infer<typeof nvValueSchema>

export const nvStateSchema = z.discriminatedUnion('kind', [
  /** Not set in this profile: the global (or the driver's default) value is used. */
  z.object({ kind: z.literal('absent'), inherited: nvValueSchema.nullable(), from: z.enum(['global', 'base', 'default']).nullable() }).strict(),
  /** NVIDIA's own predefined value for this profile. */
  z.object({ kind: z.literal('predefined'), value: nvValueSchema }).strict(),
  /** Set by a person or an app (Vizor, NVIDIA Control Panel, Profile Inspector). */
  z.object({ kind: z.literal('user'), value: nvValueSchema, predefined: nvValueSchema.nullable() }).strict()
])
export type NvState = z.infer<typeof nvStateSchema>

export const nvSettingStateSchema = z.object({ id: z.number().int().min(0).max(DWORD_MAX), state: nvStateSchema }).strict()
export type NvSettingState = z.infer<typeof nvSettingStateSchema>

export const nvProfileInfoSchema = z.object({ name: z.string().max(2048), predefined: z.boolean() }).strict()
export type NvProfileInfo = z.infer<typeof nvProfileInfoSchema>

export const nvReadSchema = z.object({ profile: nvProfileInfoSchema.nullable(), states: z.array(nvSettingStateSchema).max(16) }).strict()
export type NvRead = z.infer<typeof nvReadSchema>

export const nvApplyResultSchema = nvReadSchema.extend({ created: z.boolean() }).strict()
export type NvApplyResult = z.infer<typeof nvApplyResultSchema>

// ---- operations ------------------------------------------------------------------------------------------

export const nvOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), id: z.number().int().min(0).max(DWORD_MAX), type: z.enum(['dword', 'qword']), value: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict(),
  z.object({ op: z.literal('delete'), id: z.number().int().min(0).max(DWORD_MAX) }).strict()
])
export type NvOp = z.infer<typeof nvOpSchema>

/** Why a list of operations is not allowed, or null when it is (checked by the app and again by the admin helper). */
export function opsProblem(scope: NvScope, ops: readonly NvOp[]): string | null {
  const allowed = allowedIds(scope)
  const seen = new Set<number>()
  for (const op of ops) {
    if (!allowed.has(op.id)) return `setting 0x${hex(op.id)} is not one Vizor may change in the ${scope} profile`
    if (seen.has(op.id)) return `setting 0x${hex(op.id)} is listed twice`
    seen.add(op.id)
    if (op.op === 'set' && op.type === 'dword' && op.value > DWORD_MAX) return `0x${hex(op.id)}: ${op.value} does not fit a DWORD`
  }
  return null
}

/** The helper command's fields (src/main/helper/protocol.ts). */
export const nvApplyCommandFields = {
  exe: exeNameSchema,
  scope: z.enum(NV_SCOPES),
  ops: z.array(nvOpSchema).min(1).max(8)
}

// ---- choices ------------------------------------------------------------------------------------------------

/** "default" removes Vizor's (or anyone's) value from the profile; every other value is the group's own key. */
export const NV_DEFAULT = 'default'

export const nvChoiceSchema = z
  .object({ group: z.enum(NV_GROUPS), value: z.string().min(1).max(24) })
  .strict()
  .refine((c) => choiceProblem(c.group, c.value) === null, { message: 'not a value this setting offers' })
export type NvChoice = z.infer<typeof nvChoiceSchema>

export function choiceProblem(group: NvGroup, value: string): string | null {
  if (value === NV_DEFAULT) return null
  const def = NV_GROUP_DEFS[group]
  if (def.choices === null) {
    if (!/^\d{1,4}$/.test(value)) return 'not a whole number'
    const n = Number(value)
    return n >= 0 && n <= FRL_MAX ? null : `must be 0 to ${FRL_MAX}`
  }
  return def.choices.includes(value) ? null : 'not one of the choices'
}

/** The operations a choice means. Throws for a choice the group does not offer. */
export function opsForChoice(group: NvGroup, value: string): NvOp[] {
  const problem = choiceProblem(group, value)
  if (problem !== null) throw new Error(`${group}: "${value}" ${problem}`)
  const def = NV_GROUP_DEFS[group]
  if (value === NV_DEFAULT) return def.ids.map((id) => ({ op: 'delete' as const, id }))
  if (group === 'lowLatency') {
    const v = LOW_LATENCY_VALUES[value as LowLatencyChoice]
    return def.ids.map((id, i) => ({ op: 'set' as const, id, type: 'dword' as const, value: v[i] as number }))
  }
  return def.ids.map((id) => ({ op: 'set' as const, id, type: def.type, value: Number(value) }))
}

/** The operations that put the states back exactly; throws when a value cannot be written back. */
export function opsToRestore(before: readonly NvSettingState[]): NvOp[] {
  return before.map(({ id, state }) => {
    if (state.kind !== 'user') return { op: 'delete' as const, id }
    if (state.value.type === 'other') throw new Error(`setting 0x${hex(id)} held a value of a type Vizor cannot write back (type ${state.value.typeCode})`)
    return { op: 'set' as const, id, type: state.value.type, value: state.value.value }
  })
}

/** What the states would be after the operations (to check the driver's read-back). */
export function expectedAfter(before: readonly NvSettingState[], ops: readonly NvOp[]): NvSettingState[] {
  return before.map((s) => {
    const op = ops.find((o) => o.id === s.id)
    if (!op) return s
    if (op.op === 'set') return { id: s.id, state: { kind: 'user', value: { type: op.type, value: op.value }, predefined: s.state.kind === 'predefined' ? s.state.value : s.state.kind === 'user' ? s.state.predefined : null } }
    // A delete brings NVIDIA's predefined value back when there is one; otherwise the setting is no longer in the profile.
    const predefined = s.state.kind === 'predefined' ? s.state.value : s.state.kind === 'user' ? s.state.predefined : null
    return { id: s.id, state: predefined ? { kind: 'predefined', value: predefined } : { kind: 'absent', inherited: null, from: null } }
  })
}

// ---- reading a state ------------------------------------------------------------------------------------------

/** The value the driver uses for this game: the profile's own, or the inherited one. */
export function effectiveValue(s: NvState): NvValue | null {
  return s.kind === 'absent' ? s.inherited : s.value
}

function num(s: NvState | undefined): number | null {
  const v = s ? effectiveValue(s) : null
  return v && v.type !== 'other' ? v.value : null
}

export const CUSTOM = 'custom'

/** The choice key the states amount to: one of the group's choices, the number for fpsCap, or "custom". */
export function currentChoice(group: NvGroup, states: readonly NvSettingState[]): string {
  const def = NV_GROUP_DEFS[group]
  const of = (id: number): NvState | undefined => states.find((s) => s.id === id)?.state
  if (group === 'lowLatency') {
    const ull = num(of(NV_ID.ULL_ENABLED))
    const pr = num(of(NV_ID.PRERENDER_LIMIT))
    if (ull === 1) return 'ultra'
    if (pr === 1) return 'on'
    if (pr === null || pr === 0) return 'off'
    return CUSTOM
  }
  const first = def.ids[0] as number
  const n = num(of(first))
  if (n === null) {
    // Nothing anywhere: the driver's own default.
    if (group === 'fpsCap') return '0'
    if (group === 'vsync') return String(VSYNC.APP)
    if (group === 'texture') return String(TEXTURE.QUALITY)
    if (group === 'rbar') return '0'
    return CUSTOM
  }
  if (def.choices === null) return n <= FRL_MAX ? String(n) : CUSTOM
  return def.choices.includes(String(n)) ? String(n) : CUSTOM
}

export type NvSource = 'default' | 'nvidia' | 'user' | 'mixed'

/** Where the values come from: nothing in the profile, NVIDIA's predefined values, someone's own, or a mix. */
export function sourceOf(states: readonly NvSettingState[]): NvSource {
  const kinds = new Set(states.map((s) => (s.state.kind === 'absent' ? 'default' : s.state.kind === 'predefined' ? 'nvidia' : 'user')))
  if (kinds.size === 0) return 'default'
  if (kinds.size > 1) return 'mixed'
  return [...kinds][0] as NvSource
}

export function hex(n: number): string {
  return n.toString(16).toUpperCase().padStart(8, '0')
}

/** An English name for a value (the journal's before / after, which must not depend on the language). */
export function valueName(id: number, v: NvValue): string {
  if (v.type === 'other') return `a value of type ${v.typeCode}`
  const n = v.value
  switch (id) {
    case NV_ID.FRL_FPS:
      return n === 0 ? 'Off' : `${n} FPS`
    case NV_ID.PRERENDER_LIMIT:
      return n === 0 ? 'application decides' : String(n)
    case NV_ID.ULL_ENABLED:
    case NV_ID.RBAR_ENABLE:
      return n === 0 ? 'Off' : n === 1 ? 'On' : `0x${hex(n)}`
    case NV_ID.ULL_CPL_STATE:
      return ['Off', 'On', 'Ultra'][n] ?? `0x${hex(n)}`
    case NV_ID.PREFERRED_PSTATE:
      return ({ 0: 'Adaptive', 1: 'Prefer maximum performance', 2: 'Driver controlled', 3: 'Prefer consistent performance', 4: 'Prefer minimum power', 5: 'Normal' } as Record<number, string>)[n] ?? `0x${hex(n)}`
    case NV_ID.QUALITY_ENHANCEMENTS:
      return ({ [TEXTURE.HIGH_QUALITY]: 'High quality', 0: 'Quality', 10: 'Performance', 20: 'High performance' } as Record<number, string>)[n] ?? `0x${hex(n)}`
    case NV_ID.VSYNCMODE:
      return (
        ({ [VSYNC.APP]: 'Use the 3D application setting', [VSYNC.OFF]: 'Off', [VSYNC.ON]: 'On', [VSYNC.FAST]: 'Fast', [VSYNC.HALF]: '1/2 refresh rate', [VSYNC.THIRD]: '1/3 refresh rate', [VSYNC.QUARTER]: '1/4 refresh rate' } as Record<number, string>)[n] ??
        `0x${hex(n)}`
      )
    case NV_ID.SHADER_CACHE_SIZE:
      return n === 0 ? 'Off' : n === DWORD_MAX ? 'Unlimited' : n % 1024 === 0 ? `${n / 1024} GB` : `${n} MB`
    case NV_ID.RBAR_SIZE_LIMIT:
      return `${Math.round((n / GB) * 100) / 100} GB`
    default:
      return `0x${hex(n)}`
  }
}

/** One setting's state in fixed English words: what the journal stores and compares. */
export function stateText(id: number, s: NvState): string {
  if (s.kind === 'absent') return 'not set'
  if (s.kind === 'predefined') return `NVIDIA's value (${valueName(id, s.value)})`
  return valueName(id, s.value)
}

/** A group's states as one line, the same every time for the same states. */
export function statesText(states: readonly NvSettingState[]): string {
  if (states.length === 1) return stateText((states[0] as NvSettingState).id, (states[0] as NvSettingState).state)
  return states.map((s) => `${NV_ID_NAMES[s.id] ?? `0x${hex(s.id)}`}: ${stateText(s.id, s.state)}`).join('; ')
}

/** Are two lists the same settings in the same state? */
export function sameStates(a: readonly NvSettingState[], b: readonly NvSettingState[]): boolean {
  return statesText(a) === statesText(b)
}

/**
 * Did the driver do what the operations asked? A set must leave that value in the profile (the driver
 * may call it NVIDIA's own when it equals the predefined one); a delete must leave no value of anyone's.
 * Returns the first setting that is not as asked, or null.
 */
export function opsMismatch(after: readonly NvSettingState[], ops: readonly NvOp[]): string | null {
  for (const op of ops) {
    const s = after.find((x) => x.id === op.id)?.state
    const name = NV_ID_NAMES[op.id] ?? `0x${hex(op.id)}`
    if (!s) return `${name} was not read back`
    if (op.op === 'delete') {
      if (s.kind === 'user') return `${name} is still ${valueName(op.id, s.value)}`
      continue
    }
    const v = s.kind === 'absent' ? null : s.value
    if (v === null || v.type === 'other' || v.value !== op.value) return `${name} is ${stateText(op.id, s)}, not ${valueName(op.id, { type: op.type, value: op.value })}`
  }
  return null
}

/** The journal target of one group of one game: also how History's Undo finds the game again. */
export function journalTarget(exe: string, group: NvGroup): string {
  return NV_GROUP_DEFS[group].scope === 'base' ? `NVIDIA Base Profile: ${group}` : `NVIDIA profile of ${exe.toLowerCase()}: ${group}`
}

/** What the journal entry keeps to undo exactly. */
export const nvJournalRefSchema = z
  .object({
    exe: exeNameSchema,
    scope: z.enum(NV_SCOPES),
    group: z.enum(NV_GROUPS),
    before: z.array(nvSettingStateSchema).min(1).max(8),
    /** Vizor created the profile for this change (it is left in place on undo; only the settings go). */
    created: z.boolean()
  })
  .strict()
export type NvJournalRef = z.infer<typeof nvJournalRefSchema>

// ---- what the panel gets -------------------------------------------------------------------------------------

export type NvGpu = 'nvidia' | 'none' | 'unknown'

export interface NvGroupView {
  group: NvGroup
  states: NvSettingState[]
  /** The choice the states amount to (see currentChoice). */
  choice: string
  source: NvSource
  /** The newest change Vizor made to this group that is still on, which Undo puts back. */
  undo: { entryId: string; at: string; before: string } | null
}

export interface NvProfileSnapshot {
  gpu: NvGpu
  /** The graphics adapters could not be read. */
  gpuError: string | null
  safeMode: boolean
  gameId: string
  exe: string
  /** The game's driver profile; null when the driver has none for it yet. */
  profile: NvProfileInfo | null
  /** The Base Profile (shader cache). */
  baseProfile: NvProfileInfo | null
  groups: NvGroupView[]
  /** The driver's settings could not be read (the reason, in plain words). */
  readError: string | null
}
