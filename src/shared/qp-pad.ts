/**
 * Quick panel with a game controller (pad): hold a button chord to open or close the panel, then the d-pad or
 * the left stick moves between the tiles, A runs the tile and B closes the panel.
 *
 * Why a chord: every single button already does something in a game, and XInput cannot hide a press from the
 * game. Two buttons held together for half a second (default View + Menu) is rare in play, so the panel does
 * not open by accident. The game still sees every press, including A and B while the panel is open.
 *
 * This module is pure (no Electron, no koffi): the file, the button bits, the chord timing and the moves.
 * The main process reads XInput (src/main/quickpanel/pad-xinput.ts) and runs the polling (pad-service.ts).
 */
import { z } from 'zod'
import type { QpNavKey } from './quickpanel'

export const QP_PAD_FILE = 'quickpanel-pad.json'
export const QP_PAD_FILE_VERSION = 1

/** XINPUT_GAMEPAD wButtons bits. */
export const PAD_BUTTONS = {
  up: 0x0001,
  down: 0x0002,
  left: 0x0004,
  right: 0x0008,
  menu: 0x0010,
  view: 0x0020,
  l3: 0x0040,
  r3: 0x0080,
  lb: 0x0100,
  rb: 0x0200,
  a: 0x1000,
  b: 0x2000,
  x: 0x4000,
  y: 0x8000
} as const
export type PadButton = keyof typeof PAD_BUTTONS
const ALL_BUTTONS = Object.values(PAD_BUTTONS).reduce((a, b) => a | b, 0)

/** The chords that can open the panel: none of them is a single button, none uses A/B/X/Y or the d-pad. */
export const QP_PAD_CHORDS = {
  'view-menu': ['view', 'menu'],
  'l3-r3': ['l3', 'r3'],
  'lb-rb-view': ['lb', 'rb', 'view']
} as const satisfies Record<string, readonly PadButton[]>
export type QpPadChord = keyof typeof QP_PAD_CHORDS
export const QP_PAD_CHORD_IDS = Object.keys(QP_PAD_CHORDS) as QpPadChord[]
export const qpPadChordSchema = z.enum(['view-menu', 'l3-r3', 'lb-rb-view'])

export function chordBits(chord: QpPadChord): number {
  return QP_PAD_CHORDS[chord].reduce((a, b) => a | PAD_BUTTONS[b], 0)
}

/** How long the chord must be held. */
export const QP_PAD_HOLD_MS = 500
/** Polling while a controller is connected (about 60 a second). */
export const QP_PAD_FAST_MS = 16
/** Polling while none is connected (4 a second): reading an empty slot is slow, and nothing happens anyway. */
export const QP_PAD_SLOW_MS = 250
/** While one is connected, the empty slots are looked at again this often (a second controller). */
export const QP_PAD_RESCAN_MS = 1000
/** XInput has four slots (user indices 0-3). */
export const QP_PAD_SLOTS = [0, 1, 2, 3] as const
/** The left stick counts as a direction past half way. */
export const QP_PAD_STICK_THRESHOLD = 16384
/** Holding a direction moves again after this, then every QP_PAD_REPEAT_MS. */
export const QP_PAD_REPEAT_DELAY_MS = 400
export const QP_PAD_REPEAT_MS = 160

export const qpPadFileSchema = z
  .object({
    version: z.literal(QP_PAD_FILE_VERSION),
    /** Off by default: no polling at all until the person turns it on. */
    enabled: z.boolean(),
    chord: qpPadChordSchema
  })
  .strict()
export type QpPadFile = z.infer<typeof qpPadFileSchema>

export function createDefaultQpPadFile(): QpPadFile {
  return { version: QP_PAD_FILE_VERSION, enabled: false, chord: 'view-menu' }
}

export const qpPadPatchSchema = z.object({ enabled: z.boolean().optional(), chord: qpPadChordSchema.optional() }).strict()
export type QpPadPatch = z.infer<typeof qpPadPatchSchema>

/** One XInput read (XINPUT_STATE). */
export interface PadRaw {
  packet: number
  buttons: number
  lt: number
  rt: number
  lx: number
  ly: number
  rx: number
  ry: number
}

/** Several controllers count as one: the buttons of all of them, the stick pushed furthest. */
export function mergePads(a: PadRaw | null, b: PadRaw): PadRaw {
  if (!a) return { ...b }
  const far = Math.max(Math.abs(b.lx), Math.abs(b.ly)) > Math.max(Math.abs(a.lx), Math.abs(a.ly)) ? b : a
  return { ...a, buttons: a.buttons | b.buttons, lt: Math.max(a.lt, b.lt), rt: Math.max(a.rt, b.rt), lx: far.lx, ly: far.ly }
}

/** The names of the buttons held, for the Debug view. */
export function buttonNames(buttons: number): PadButton[] {
  return (Object.keys(PAD_BUTTONS) as PadButton[]).filter((k) => (buttons & PAD_BUTTONS[k]) !== 0)
}

type Dir = 'Up' | 'Down' | 'Left' | 'Right'

/** The direction of the d-pad, else of the left stick (past the threshold, the larger axis), else null. */
export function padDirection(p: PadRaw): Dir | null {
  if (p.buttons & PAD_BUTTONS.up) return 'Up'
  if (p.buttons & PAD_BUTTONS.down) return 'Down'
  if (p.buttons & PAD_BUTTONS.left) return 'Left'
  if (p.buttons & PAD_BUTTONS.right) return 'Right'
  const ax = Math.abs(p.lx)
  const ay = Math.abs(p.ly)
  if (Math.max(ax, ay) < QP_PAD_STICK_THRESHOLD) return null
  // XInput's Y axis points up.
  if (ay >= ax) return p.ly > 0 ? 'Up' : 'Down'
  return p.lx > 0 ? 'Right' : 'Left'
}

export type PadEvent = 'toggle' | QpNavKey

/**
 * Turns reads into panel events. Pure and timed by the caller (`now` in ms).
 *
 * Chord: exactly the chord's buttons (no other button) held for QP_PAD_HOLD_MS fires 'toggle' once. Letting
 * go early, or pressing another button, starts the count again. After it fired, the chord must be let go
 * before it can fire again (holding it does not open and close the panel over and over).
 *
 * While the panel is open: a new direction moves at once and repeats while held; A (a new press) is Enter,
 * B is Escape. A button or direction already held when the panel opened needs a fresh press.
 */
export class PadInput {
  private holdSince: number | null = null
  private latched = false
  private prevButtons = 0
  private prevDir: Dir | null = null
  private repeatAt: number | null = null

  constructor(private chord: number) {}

  setChord(bits: number): void {
    this.chord = bits
    this.holdSince = null
    this.latched = false
  }

  /** The ms the chord has been held now (Debug), or null. */
  heldFor(now: number): number | null {
    return this.holdSince === null ? null : now - this.holdSince
  }

  step(p: PadRaw | null, now: number, open: boolean): PadEvent[] {
    if (!p) {
      this.holdSince = null
      this.latched = false
      this.prevButtons = 0
      this.prevDir = null
      this.repeatAt = null
      return []
    }
    const out: PadEvent[] = []
    const buttons = p.buttons & ALL_BUTTONS
    // The chord.
    if (this.latched) {
      if ((buttons & this.chord) !== this.chord) this.latched = false
      this.holdSince = null
    } else if (buttons === this.chord) {
      if (this.holdSince === null) this.holdSince = now
      if (now - this.holdSince >= QP_PAD_HOLD_MS) {
        out.push('toggle')
        this.latched = true
        this.holdSince = null
      }
    } else this.holdSince = null

    // Moving and choosing, only while open (and not in the read that toggled).
    const dir = padDirection(p)
    const pressed = buttons & ~this.prevButtons
    if (open && out.length === 0) {
      if (dir !== this.prevDir) {
        if (dir !== null) {
          out.push(dir)
          this.repeatAt = now + QP_PAD_REPEAT_DELAY_MS
        } else this.repeatAt = null
      } else if (dir !== null && this.repeatAt !== null && now >= this.repeatAt) {
        out.push(dir)
        this.repeatAt = now + QP_PAD_REPEAT_MS
      }
      if (pressed & PAD_BUTTONS.a) out.push('Enter')
      if (pressed & PAD_BUTTONS.b) out.push('Escape')
    } else this.repeatAt = null
    this.prevDir = dir
    this.prevButtons = buttons
    return out
  }
}

/** How often to read: never when off, fast with a controller, slow without. */
export function padPollMs(on: boolean, connected: boolean): number | null {
  if (!on) return null
  return connected ? QP_PAD_FAST_MS : QP_PAD_SLOW_MS
}

// ---- what the page draws ------------------------------------------------------------------------

export interface QpPadSnapshot {
  file: QpPadFile
  loadError: string | null
  safeMode: boolean
  /** Where the reads come from: Windows' XInput, or the safe-mode fake. */
  source: 'xinput' | 'fake'
  /** The quick panel itself is switched off (the controller is not read then). */
  panelOff: boolean
  /** 'off': not reading at all. */
  polling: 'off' | 'fast' | 'slow'
  pollMs: number | null
  /** The XInput slots with a controller (0-3). */
  connected: number[]
  /** Reading failed (XInput could not be loaded or answered with an error); reading stopped. */
  error: string | null
  /** Debug: the last read, merged over the connected controllers. */
  raw: (PadRaw & { names: PadButton[] }) | null
  /** Debug: what the controller last did on the panel. */
  lastEvent: { event: PadEvent; at: string } | null
  reads: number
}
