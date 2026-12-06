/**
 * Soundboard overlay: hold a hotkey in a game to see a small grid of soundboard pads on top of it,
 * pick one with the mouse or its number key, let go of the hotkey to hide it.
 *
 * This module holds what the page, the overlay window and the main process share: the
 * sboverlay.json file, the snapshot the page draws, the view the overlay window draws and the pure
 * helpers (which pads, the number keys, the grid size and where it goes, the Windows key codes to
 * watch for the release). No Electron here.
 *
 * The overlay is a normal always-on-top window on the desktop, like the FPS overlay and the
 * crosshair: nothing is drawn inside a game. Exclusive-fullscreen games cover it.
 */
import { z } from 'zod'
import { acceleratorSchema, idSchema } from './schemas'
import { normalizeAccelerator } from './sound-hotkeys'
import type { Settings } from './schemas'
import type { SoundColor } from './sounds'

export const SBO_FILE = 'sboverlay.json'
export const SBO_FILE_VERSION = 1
/** Default key. The feature starts switched off, so nothing is taken from other programs until it is on. */
export const SBO_DEFAULT_HOTKEY = 'CommandOrControl+Shift+S'
/** Ten pads at most: the number keys 1 to 9 and 0. */
export const SBO_MAX_PADS = 10
/** How often the hotkey is checked for its release while the overlay is shown. */
export const SBO_POLL_MS = 30
/** How long the "Show a preview" button shows the overlay. */
export const SBO_PREVIEW_MS = 4000

export const SBO_SIZES = ['small', 'medium', 'large'] as const
export type SboSize = (typeof SBO_SIZES)[number]
export const SBO_POSITIONS = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
export type SboPosition = (typeof SBO_POSITIONS)[number]
/** first = favourites first, then the board order; favourites = only favourites; chosen = the ones picked on the page. */
export const SBO_PAD_MODES = ['first', 'favourites', 'chosen'] as const
export type SboPadMode = (typeof SBO_PAD_MODES)[number]
export const SBO_OPACITY = { min: 0.4, max: 1, default: 0.95 } as const

/** Pixel size of one pad, and the grid's columns. */
export const SBO_CELL: Record<SboSize, number> = { small: 76, medium: 100, large: 132 }
export const SBO_COLUMNS = 5
const GAP = 6
const PADDING = 10
const HEADER = 26
const MARGIN = 24

export const sboFileSchema = z
  .object({
    version: z.literal(SBO_FILE_VERSION),
    enabled: z.boolean(),
    hotkey: acceleratorSchema.nullable(),
    size: z.enum(SBO_SIZES),
    position: z.enum(SBO_POSITIONS),
    opacity: z.number().min(SBO_OPACITY.min).max(SBO_OPACITY.max),
    padMode: z.enum(SBO_PAD_MODES),
    /** Sound ids, in the order they get the number keys. Ids of deleted sounds are skipped when shown. */
    chosen: z.array(idSchema).max(SBO_MAX_PADS)
  })
  .strict()
  .superRefine((f, ctx) => {
    if (new Set(f.chosen).size !== f.chosen.length) ctx.addIssue({ code: 'custom', path: ['chosen'], message: 'a sound is chosen twice' })
  })
export type SboFile = z.infer<typeof sboFileSchema>

export function createDefaultSboFile(): SboFile {
  return {
    version: SBO_FILE_VERSION,
    enabled: false,
    hotkey: SBO_DEFAULT_HOTKEY,
    size: 'medium',
    position: 'center',
    opacity: SBO_OPACITY.default,
    padMode: 'first',
    chosen: []
  }
}

/** What the page may change in one call (the hotkey has its own channel: it is checked against the others). */
export const sboPatchSchema = z
  .object({
    enabled: z.boolean(),
    size: z.enum(SBO_SIZES),
    position: z.enum(SBO_POSITIONS),
    opacity: z.number().min(SBO_OPACITY.min).max(SBO_OPACITY.max),
    padMode: z.enum(SBO_PAD_MODES),
    chosen: z.array(idSchema).max(SBO_MAX_PADS)
  })
  .partial()
  .strict()
export type SboPatch = z.infer<typeof sboPatchSchema>

// ---- pads -------------------------------------------------------------------------------------

/** The number key of the pad at `index` (0-based): 1..9, then 0. */
export function padKey(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= SBO_MAX_PADS) throw new Error(`no number key for pad ${index}`)
  return index === 9 ? '0' : String(index + 1)
}

export interface SboPad {
  soundId: string
  name: string
  color: SoundColor
  /** "1".."9", "0". */
  key: string
  /** The file is not where it was. Shown, but marked. */
  missing: boolean
}

interface PadSound {
  id: string
  name: string
  color: SoundColor
  favourite: boolean
}

/** The pads the overlay shows, at most ten, each with its number key. */
export function overlayPads(sounds: readonly PadSound[], missing: readonly string[], file: Pick<SboFile, 'padMode' | 'chosen'>): SboPad[] {
  let picked: PadSound[]
  switch (file.padMode) {
    case 'first':
      picked = [...sounds.filter((s) => s.favourite), ...sounds.filter((s) => !s.favourite)]
      break
    case 'favourites':
      picked = sounds.filter((s) => s.favourite)
      break
    case 'chosen': {
      const byId = new Map(sounds.map((s) => [s.id, s]))
      picked = file.chosen.map((id) => byId.get(id)).filter((s): s is PadSound => s !== undefined)
      break
    }
  }
  const gone = new Set(missing)
  return picked.slice(0, SBO_MAX_PADS).map((s, i) => ({ soundId: s.id, name: s.name, color: s.color, key: padKey(i), missing: gone.has(s.id) }))
}

/** The accelerators of the number keys while the hotkey is held: its modifiers plus the digit. */
export function digitAccelerators(hotkey: string, count: number): { key: string; accelerator: string }[] {
  const mods = normalizeAccelerator(hotkey).split('+').slice(0, -1)
  const out: { key: string; accelerator: string }[] = []
  for (let i = 0; i < Math.min(count, SBO_MAX_PADS); i++) {
    const key = padKey(i)
    out.push({ key, accelerator: [...mods, key].join('+') })
  }
  return out
}

// ---- the window ---------------------------------------------------------------------------------

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Size of the overlay window (DIP) for `count` pads. An empty board still gets one cell for its message. */
export function gridSize(count: number, size: SboSize): { columns: number; rows: number; width: number; height: number } {
  const cell = SBO_CELL[size]
  const n = Math.max(1, count)
  const columns = Math.min(SBO_COLUMNS, n)
  const rows = Math.ceil(n / SBO_COLUMNS)
  // An empty board shows a sentence: give it the width of three cells.
  const shownColumns = count === 0 ? 3 : columns
  return {
    columns,
    rows,
    width: shownColumns * cell + (shownColumns - 1) * GAP + 2 * PADDING,
    height: HEADER + rows * cell + (rows - 1) * GAP + 2 * PADDING
  }
}

/** Where the window goes on a display (its full bounds: a borderless game covers the taskbar). */
export function placeGrid(position: SboPosition, area: Rect, width: number, height: number): Rect {
  const left = area.x + MARGIN
  const right = area.x + area.width - width - MARGIN
  const top = area.y + MARGIN
  const bottom = area.y + area.height - height - MARGIN
  const r = (x: number, y: number): Rect => ({ x: Math.round(x), y: Math.round(y), width, height })
  switch (position) {
    case 'center':
      return r(area.x + (area.width - width) / 2, area.y + (area.height - height) / 2)
    case 'top-left':
      return r(left, top)
    case 'top-right':
      return r(right, top)
    case 'bottom-left':
      return r(left, bottom)
    case 'bottom-right':
      return r(right, bottom)
  }
}

// ---- the release check ----------------------------------------------------------------------------

const VK_SHIFT = 0x10
const VK_CONTROL = 0x11
const VK_MENU = 0x12

/** The Windows virtual-key code of an accelerator's main key, or null when it cannot be watched. */
export function vkOfKey(key: string): number | null {
  const k = key.toUpperCase()
  if (/^[A-Z]$/.test(k) || /^[0-9]$/.test(k)) return k.charCodeAt(0)
  const f = /^F([1-9]|1[0-9]|2[0-4])$/.exec(k)
  if (f) return 0x6f + Number(f[1])
  return null
}

/**
 * Every key of the hotkey, as virtual-key codes: the overlay hides as soon as one of them is up.
 * Raises when a part cannot be watched (the page refuses such a key before it is saved).
 */
export function holdKeys(accel: string): number[] {
  const parts = normalizeAccelerator(accel).split('+')
  const out: number[] = []
  for (const p of parts) {
    if (p === 'Ctrl') out.push(VK_CONTROL)
    else if (p === 'Shift') out.push(VK_SHIFT)
    else if (p === 'Alt') out.push(VK_MENU)
    else if (p === 'Super') throw new Error('the Windows key cannot be part of the overlay hotkey')
    else {
      const vk = vkOfKey(p)
      if (vk === null) throw new Error(`the key "${p}" cannot be watched for its release`)
      out.push(vk)
    }
  }
  return out
}

/** The main key of an accelerator ("Ctrl+Shift+S" -> "S"). */
export function mainKey(accel: string): string {
  return normalizeAccelerator(accel).split('+').at(-1) ?? ''
}

// ---- what is sent ---------------------------------------------------------------------------------

export type SboHideReason = 'released' | 'preview-ended' | 'turned-off' | 'hotkey-changed' | 'shutdown'

export interface SboPick {
  soundId: string
  name: string
  via: 'mouse' | 'key'
  at: string
  /** Why it did not play, or null. */
  error: string | null
}

/** Debug-level facts: what the window and the focus did the last time it was shown. */
export interface SboDiagnostics {
  /** How many times the hotkey was pressed (key repeats while it is held are not counted). */
  presses: number
  lastShownAt: string | null
  lastHiddenAt: string | null
  lastHideReason: SboHideReason | null
  /** How long it was shown the last time, in ms. */
  shownMs: number | null
  /** The process in front just before showing and while shown (pid; 0 = none could be read). */
  foregroundBefore: number | null
  foregroundWhileShown: number | null
  /** The game kept the focus (the front window did not change). null before the first show. */
  focusKept: boolean | null
  /** Where the window was put (DIP). */
  bounds: Rect | null
  /** The number keys that were registered the last time it was shown. */
  digitsRegistered: string[]
  /** Number keys that could not be registered, and why. */
  digitProblems: { key: string; reason: string }[]
  /** Virtual-key codes watched for the release. */
  holdKeys: number[]
  pollMs: number
  /** The window is never focusable: clicking it does not take the focus from the game. */
  focusable: false
  lastPick: SboPick | null
  /** A reading of the key state or the front window failed. */
  lastError: string | null
}

export interface SboSnapshot {
  file: SboFile
  /** Why the hotkey is not active (safe mode, a clash, taken by another program), or null. */
  hotkeyProblem: string | null
  hotkeyActive: boolean
  visible: boolean
  /** What the overlay would show now. */
  pads: SboPad[]
  safeMode: boolean
  loadError: string | null
  diag: SboDiagnostics
}

/** What the overlay window draws. */
export interface SboView {
  pads: SboPad[]
  size: SboSize
  columns: number
  playing: string[]
  /** The last pick while it is shown, for a short highlight or an error line. */
  picked: { soundId: string; error: string | null } | null
  preview: boolean
  /** The hotkey, for the "release ... to hide" line. */
  hotkey: string | null
}


/** One message to the overlay window: what to draw and the app's look (theme variables). */
export interface SboWindowPayload {
  view: SboView
  settings: Settings
}

/** What the overlay window's preload puts on window.sbOverlay. */
export interface SboWindowApi {
  pick(soundId: string): void
  onView(listener: (payload: SboWindowPayload) => void): () => void
}
