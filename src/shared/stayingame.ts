/**
 * stayingame: "While this game is in front" (a game's page, every switch off by default).
 *  - keep the mouse on the game's monitor (ClipCursor, only while the game's window is in front);
 *  - turn off the Windows key (a low-level keyboard hook, the way Microsoft documents it for games);
 *  - no Sticky Keys popup (the Sticky / Filter / Toggle Keys shortcut flags cleared, session only).
 * Everything is put back the moment the game is not in front, when it closes, when Vizor quits, and at the
 * next start after a crash (the restore file below). Shapes, the file schema and pure helpers only.
 */
import { z } from 'zod'

/** Holds what to put back; exists only while something is changed. */
export const STAY_FILE = 'stay-in-game.json'
export const STAY_FILE_VERSION = 1

export const stayChoiceSchema = z.object({
  keepMouse: z.boolean().optional(),
  noWinKey: z.boolean().optional(),
  noStickyKeys: z.boolean().optional()
})
export type StayChoice = z.infer<typeof stayChoiceSchema>

export const stayOn = (c: StayChoice | undefined): boolean => c?.keepMouse === true || c?.noWinKey === true || c?.noStickyKeys === true

/** The dwFlags of STICKYKEYS, FILTERKEYS and TOGGLEKEYS. */
export interface AccessFlags {
  sticky: number
  filter: number
  toggle: number
}

const flags = z.number().int().min(0).max(0xffffffff)
export const stayFileSchema = z.object({
  version: z.literal(STAY_FILE_VERSION),
  /** The flags found before Vizor cleared the shortcuts; null while they are not changed. */
  keys: z.object({ sticky: flags, filter: flags, toggle: flags }).nullable(),
  /** The rectangle Vizor confined the mouse to; the next start frees it, only if it is still that one. */
  clipped: z.object({ left: z.number().int(), top: z.number().int(), right: z.number().int(), bottom: z.number().int() }).nullable(),
  savedAt: z.string()
})
export type StayFile = z.infer<typeof stayFileSchema>

// The same bit in all three: the feature on, its keyboard shortcut active, and the "turn it on?" question.
const FEATURE_ON = 0x1
const HOTKEY_ACTIVE = 0x4
const CONFIRM_HOTKEY = 0x8

/**
 * The flags with the shortcuts off (Shift five times, right Shift held, Num Lock held), as Microsoft's
 * "Disabling shortcut keys in games" does: a feature the person has turned on is left exactly as it is.
 */
export function withoutShortcuts(f: AccessFlags): AccessFlags {
  const off = (v: number): number => ((v & FEATURE_ON) !== 0 ? v : (v & ~(HOTKEY_ACTIVE | CONFIRM_HOTKEY)) >>> 0)
  return { sticky: off(f.sticky), filter: off(f.filter), toggle: off(f.toggle) }
}
