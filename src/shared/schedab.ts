/**
 * schedab: Windows foreground scheduling presets (Win32PrioritySeparation) with a guided A/B test.
 *
 * Vizor changes ONE registry value, HKLM\SYSTEM\CurrentControlSet\Control\PriorityControl\Win32PrioritySeparation
 * (a DWORD). Windows reads it again as soon as it changes, so a preset applies at once, without a restart.
 * The change goes through the admin helper and the change journal (Doctor › History); the value found before
 * Vizor's first change is kept in the journal line, and Undo writes back exactly that.
 *
 * The low six bits are three 2-bit fields (Windows Internals, "Quantum"; Microsoft Learn,
 * "Win32PrioritySeparation"):
 *   bits 4-5  interval length   1 = long, 2 = short, 0 or 3 = the edition's default (short on desktop Windows)
 *   bits 2-3  interval kind     1 = variable, 2 = fixed, 0 or 3 = the edition's default (variable on desktop Windows)
 *   bits 0-1  foreground boost  0 = none (1:1), 1 = 2:1, 2 or 3 = 3:1 (only acts with variable intervals)
 *
 * Shapes and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'

export const SCHED_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl'
export const SCHED_VALUE_NAME = 'Win32PrioritySeparation'
/** The journal target: the full registry path of the one value. */
export const SCHED_TARGET = `${SCHED_KEY}\\${SCHED_VALUE_NAME}`
/** What Windows ships on desktop editions. */
export const WINDOWS_DEFAULT_VALUE = 2
export const SCHED_DWORD_MAX = 4294967295

// ---- the value as read ------------------------------------------------------------------------------

export const schedStateSchema = z
  .object({
    /** absent: no value (Windows uses its default); dword: a number; other: a value of another type (left alone). */
    kind: z.enum(['absent', 'dword', 'other']),
    value: z.number().int().min(0).max(SCHED_DWORD_MAX).nullable()
  })
  .strict()
  .refine((s) => (s.kind === 'dword') === (s.value !== null), { message: 'a dword has a value, nothing else has one' })
export type SchedState = z.infer<typeof schedStateSchema>

export const dword = (value: number): SchedState => ({ kind: 'dword', value })

export function sameSched(a: SchedState, b: SchedState): boolean {
  return a.kind === b.kind && a.value === b.value
}

/** "0x26" style. */
export function hex(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`
}

// ---- the bits ---------------------------------------------------------------------------------------

export type IntervalLength = 'default' | 'long' | 'short'
export type IntervalKind = 'default' | 'variable' | 'fixed'
export type ForegroundBoost = 'none' | 'double' | 'triple'

export interface SchedBits {
  length: IntervalLength
  kind: IntervalKind
  boost: ForegroundBoost
  /** What desktop Windows actually does with "default": short and variable. */
  effectiveLength: 'long' | 'short'
  effectiveKind: 'variable' | 'fixed'
  /** The boost only stretches the foreground's interval when intervals are variable. */
  boostActs: boolean
  /** Bits above the low six are set (Windows ignores them). */
  extraBits: boolean
}

export function decodeBits(value: number): SchedBits {
  const len = (value >> 4) & 3
  const kind = (value >> 2) & 3
  const boost = value & 3
  const length: IntervalLength = len === 1 ? 'long' : len === 2 ? 'short' : 'default'
  const k: IntervalKind = kind === 1 ? 'variable' : kind === 2 ? 'fixed' : 'default'
  const b: ForegroundBoost = boost === 0 ? 'none' : boost === 1 ? 'double' : 'triple'
  const effectiveKind = k === 'fixed' ? 'fixed' : 'variable'
  return {
    length,
    kind: k,
    boost: b,
    effectiveLength: length === 'long' ? 'long' : 'short',
    effectiveKind,
    boostActs: effectiveKind === 'variable' && b !== 'none',
    extraBits: value > 0x3f
  }
}

/** Two values that desktop Windows schedules the same way (0x2 and 0x26, for example). */
export function sameBehaviour(a: number, b: number): boolean {
  const x = decodeBits(a)
  const y = decodeBits(b)
  return x.effectiveLength === y.effectiveLength && x.effectiveKind === y.effectiveKind && (x.effectiveKind === 'fixed' || x.boost === y.boost)
}

// ---- the presets ------------------------------------------------------------------------------------

export const SCHED_PRESET_IDS = ['original', 'responsive', 'steady', 'steadyBoost', 'longVariable', 'longFixed'] as const
export type SchedPresetId = (typeof SCHED_PRESET_IDS)[number]
export const schedPresetIdSchema = z.enum(SCHED_PRESET_IDS)

export interface SchedPreset {
  id: SchedPresetId
  /** null for "original": the value this PC had before Vizor changed it, whatever it was. */
  value: number | null
  /** Shown only under "More presets". */
  extra: boolean
}

export const SCHED_PRESETS: readonly SchedPreset[] = [
  { id: 'original', value: null, extra: false },
  { id: 'responsive', value: 0x26, extra: false },
  { id: 'steady', value: 0x28, extra: false },
  { id: 'steadyBoost', value: 0x2a, extra: false },
  { id: 'longVariable', value: 0x16, extra: true },
  { id: 'longFixed', value: 0x18, extra: true }
]

export function presetById(id: SchedPresetId): SchedPreset {
  const p = SCHED_PRESETS.find((x) => x.id === id)
  if (!p) throw new Error(`schedab: unknown preset "${String(id)}"`)
  return p
}

/** The state a preset writes; "original" is the value kept from before Vizor's first change. */
export function presetState(id: SchedPresetId, original: SchedState): SchedState {
  const p = presetById(id)
  return p.value === null ? original : dword(p.value)
}

/** Which preset the value now is (original first, so an original 0x26 reads as "original"). null: none of them. */
export function presetOf(now: SchedState, original: SchedState): SchedPresetId | null {
  for (const p of SCHED_PRESETS) if (sameSched(presetState(p.id, original), now)) return p.id
  return null
}

// ---- the A/B test -----------------------------------------------------------------------------------

export type AbArm = 'a' | 'b'
export type AbOutcome = 'b-smoother' | 'a-smoother' | 'same' | 'not-enough' | 'ended'

export interface AbProgress {
  /** 1-based. */
  part: number
  parts: number
  arm: AbArm
  phase: 'switching' | 'settling' | 'measuring'
  secondsLeftInPart: number
  secondsLeftTotal: number
  blocks: number
}

export interface AbResult {
  gameId: string
  gameName: string
  a: SchedPresetId
  b: SchedPresetId
  outcome: AbOutcome
  /** The plain verdict sentence. */
  sentence: string
  /** 1% low of A and B (mean of the parts used), null when not measured. */
  lowA: number | null
  lowB: number | null
  /** B against A in 1% lows, percent (positive: B is smoother). */
  lowDiffPct: number | null
  avgA: number | null
  avgB: number | null
  usablePairs: number
  /** Which one the person kept (null: not chosen yet; the value is as it was before the test). */
  kept: AbArm | null
  problems: string[]
}

export interface AbSnapshot {
  gameId: string
  canStart: boolean
  blocked: string | null
  progress: AbProgress | null
  /** The A and B of the test that runs. */
  running: { a: SchedPresetId; b: SchedPresetId } | null
  result: AbResult | null
}

// ---- what the page gets -----------------------------------------------------------------------------

export interface SchedSnapshot {
  /** The value now; null when it could not be read (then `readError` says why). */
  state: SchedState | null
  readError: string | null
  /** The value before Vizor's first change (the journal line's), or the value now when Vizor changed nothing. */
  original: SchedState | null
  /** A Vizor change is in effect (Undo is offered). */
  changed: boolean
  journalId: string | null
  /** The preset the value now matches. */
  preset: SchedPresetId | null
  safeMode: boolean
  ab: AbSnapshot | null
}

/** Text for a value; absent means Windows' default. */
export function stateWords(s: SchedState | null): { hex: string | null; absent: boolean; other: boolean } {
  if (s === null) return { hex: null, absent: false, other: false }
  if (s.kind === 'absent') return { hex: null, absent: true, other: false }
  if (s.kind === 'other') return { hex: null, absent: false, other: true }
  return { hex: hex(s.value ?? 0), absent: false, other: false }
}
