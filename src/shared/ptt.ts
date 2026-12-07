/**
 * ptt: push-to-talk for the microphone, for every app (Audio page, Microphone tab; off by default).
 *
 * Hold a key, a mouse side button or a controller button and the microphone is on; let go and it is
 * muted again after a short delay. Or press once to talk and again to mute (toggle). The mute is the
 * Windows one of a recording device (IAudioEndpointVolume::SetMute), so Discord, games and browsers
 * all get silence, whatever they use.
 *
 * Which recording device is muted ("Automatic"):
 *  - while Vizor's microphone engine or voice changer runs, the recording side of the cable it writes
 *    to ("CABLE Output"): that is what the others hear. The real microphone is left alone, because the
 *    engine reads it (a muted microphone would look like a dead one to the engine's no-input check);
 *  - otherwise the Windows default recording device and the default communications device (both,
 *    when they differ).
 * A device chosen by hand is muted instead, whatever runs.
 *
 * What each device had before is written to ptt.json before it is first muted, and put back when
 * push-to-talk is turned off, when Vizor quits, or at the next start after a crash.
 *
 * Shapes, the file schema and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'
import { PAD_BUTTONS, type PadButton, type PadRaw } from './qp-pad'

export const PTT_FILE = 'ptt.json'
export const PTT_FILE_VERSION = 1

/** How often the key, mouse button or controller is read while push-to-talk is on. */
export const PTT_POLL_MS = 15
/** How often the engine and the recording devices are looked at again (an engine started, a default changed). */
export const PTT_RETARGET_MS = 2000
/** How often the controller slots without a controller are looked at for one. */
export const PTT_PAD_RESCAN_MS = 1000
export const PTT_DELAY_MIN = 0
export const PTT_DELAY_MAX = 2000
export const PTT_DELAY_DEFAULT = 200
/** XInput's own threshold for a pulled trigger (XINPUT_GAMEPAD_TRIGGER_THRESHOLD). */
export const PTT_TRIGGER_THRESHOLD = 30

export const PTT_MODES = ['hold', 'toggle'] as const
export type PttMode = (typeof PTT_MODES)[number]

// ---- the key ----------------------------------------------------------------------------------------

/**
 * The keyboard keys push-to-talk can use: KeyboardEvent.code -> Windows virtual-key code and its name.
 * The Windows keys are not offered. Nothing is registered with Windows: the key is only read, so it
 * still reaches the game (as Discord's push-to-talk does).
 */
export const PTT_KEYS: Readonly<Record<string, { vk: number; label: string }>> = (() => {
  const keys: Record<string, { vk: number; label: string }> = {}
  for (let c = 65; c <= 90; c++) keys[`Key${String.fromCharCode(c)}`] = { vk: c, label: String.fromCharCode(c) }
  for (let d = 0; d <= 9; d++) keys[`Digit${d}`] = { vk: 48 + d, label: String(d) }
  for (let f = 1; f <= 24; f++) keys[`F${f}`] = { vk: 0x6f + f, label: `F${f}` }
  for (let n = 0; n <= 9; n++) keys[`Numpad${n}`] = { vk: 0x60 + n, label: `Num ${n}` }
  Object.assign(keys, {
    NumpadMultiply: { vk: 0x6a, label: 'Num *' },
    NumpadAdd: { vk: 0x6b, label: 'Num +' },
    NumpadSubtract: { vk: 0x6d, label: 'Num -' },
    NumpadDecimal: { vk: 0x6e, label: 'Num .' },
    NumpadDivide: { vk: 0x6f, label: 'Num /' },
    Space: { vk: 0x20, label: 'Space' },
    Tab: { vk: 0x09, label: 'Tab' },
    CapsLock: { vk: 0x14, label: 'Caps Lock' },
    ShiftLeft: { vk: 0xa0, label: 'Left Shift' },
    ShiftRight: { vk: 0xa1, label: 'Right Shift' },
    ControlLeft: { vk: 0xa2, label: 'Left Ctrl' },
    ControlRight: { vk: 0xa3, label: 'Right Ctrl' },
    AltLeft: { vk: 0xa4, label: 'Left Alt' },
    AltRight: { vk: 0xa5, label: 'Right Alt' },
    Backquote: { vk: 0xc0, label: '`' },
    Minus: { vk: 0xbd, label: '-' },
    Equal: { vk: 0xbb, label: '=' },
    BracketLeft: { vk: 0xdb, label: '[' },
    BracketRight: { vk: 0xdd, label: ']' },
    Backslash: { vk: 0xdc, label: '\\' },
    Semicolon: { vk: 0xba, label: ';' },
    Quote: { vk: 0xde, label: "'" },
    Comma: { vk: 0xbc, label: ',' },
    Period: { vk: 0xbe, label: '.' },
    Slash: { vk: 0xbf, label: '/' },
    Insert: { vk: 0x2d, label: 'Insert' },
    Delete: { vk: 0x2e, label: 'Delete' },
    Home: { vk: 0x24, label: 'Home' },
    End: { vk: 0x23, label: 'End' },
    PageUp: { vk: 0x21, label: 'Page Up' },
    PageDown: { vk: 0x22, label: 'Page Down' },
    ArrowUp: { vk: 0x26, label: 'Up' },
    ArrowDown: { vk: 0x28, label: 'Down' },
    ArrowLeft: { vk: 0x25, label: 'Left' },
    ArrowRight: { vk: 0x27, label: 'Right' },
    Pause: { vk: 0x13, label: 'Pause' },
    ScrollLock: { vk: 0x91, label: 'Scroll Lock' }
  })
  return keys
})()

const KEY_VKS = new Set(Object.values(PTT_KEYS).map((k) => k.vk))

/** The mouse buttons push-to-talk can use (never the left or right button). */
export const PTT_MOUSE_BUTTONS = ['middle', 'x1', 'x2'] as const
export type PttMouseButton = (typeof PTT_MOUSE_BUTTONS)[number]
export const MOUSE_VK: Record<PttMouseButton, number> = { middle: 0x04, x1: 0x05, x2: 0x06 }
/** MouseEvent.button -> the button (1 middle, 3 back = X1, 4 forward = X2). */
export const MOUSE_EVENT_BUTTON: Readonly<Record<number, PttMouseButton>> = { 1: 'middle', 3: 'x1', 4: 'x2' }

export const PTT_PAD_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'l3', 'r3', 'view', 'menu', 'up', 'down', 'left', 'right'] as const satisfies readonly (PadButton | 'lt' | 'rt')[]
export type PttPadButton = (typeof PTT_PAD_BUTTONS)[number]

export const pttBindingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('key'), vk: z.number().int().refine((v) => KEY_VKS.has(v), { message: 'not a key push-to-talk can use' }) }).strict(),
  z.object({ kind: z.literal('mouse'), button: z.enum(PTT_MOUSE_BUTTONS) }).strict(),
  z.object({ kind: z.literal('pad'), button: z.enum(PTT_PAD_BUTTONS) }).strict()
])
export type PttBinding = z.infer<typeof pttBindingSchema>

/** The key's name ("F", "Left Alt") for a key binding, null for the others (they are translated). */
export function keyLabel(vk: number): string | null {
  return Object.values(PTT_KEYS).find((k) => k.vk === vk)?.label ?? null
}

/** Is the binding down in this controller state. */
export function padPressed(button: PttPadButton, p: PadRaw): boolean {
  if (button === 'lt') return p.lt >= PTT_TRIGGER_THRESHOLD
  if (button === 'rt') return p.rt >= PTT_TRIGGER_THRESHOLD
  return (p.buttons & PAD_BUTTONS[button]) !== 0
}

// ---- the file ---------------------------------------------------------------------------------------

export const pttDeviceSchema = z.object({ id: z.string().min(1).max(512), name: z.string().max(256) }).strict()
export type PttDevice = z.infer<typeof pttDeviceSchema>

/** A recording device Vizor muted, with the mute it had before (put back on off, quit and after a crash). */
export const pttHeldSchema = z.object({ id: z.string().min(1).max(512), name: z.string().max(256), muted: z.boolean() }).strict()
export type PttHeld = z.infer<typeof pttHeldSchema>

export const pttFileSchema = z
  .object({
    version: z.literal(PTT_FILE_VERSION),
    enabled: z.boolean(),
    mode: z.enum(PTT_MODES),
    binding: pttBindingSchema,
    releaseDelayMs: z.number().int().min(PTT_DELAY_MIN).max(PTT_DELAY_MAX),
    /** null = Automatic (see the top of this file). */
    device: pttDeviceSchema.nullable(),
    /** A short sound when the microphone goes on and off. */
    cue: z.boolean(),
    held: z.array(pttHeldSchema).max(16)
  })
  .strict()
export type PttFile = z.infer<typeof pttFileSchema>

export function createDefaultPttFile(): PttFile {
  return {
    version: PTT_FILE_VERSION,
    enabled: false,
    mode: 'hold',
    binding: { kind: 'mouse', button: 'x1' },
    releaseDelayMs: PTT_DELAY_DEFAULT,
    device: null,
    cue: false,
    held: []
  }
}

export const pttPatchSchema = z
  .object({
    enabled: z.boolean(),
    mode: z.enum(PTT_MODES),
    binding: pttBindingSchema,
    releaseDelayMs: z.number().int().min(PTT_DELAY_MIN).max(PTT_DELAY_MAX),
    device: pttDeviceSchema.nullable(),
    cue: z.boolean()
  })
  .partial()
  .strict()
export type PttPatch = z.infer<typeof pttPatchSchema>

// ---- the recording devices --------------------------------------------------------------------------

export interface CaptureDevice {
  id: string
  name: string
  muted: boolean
}

export interface CaptureList {
  devices: CaptureDevice[]
  /** The default recording device (console role) and the default communications device; null when none. */
  defaultId: string | null
  commsId: string | null
}

/** Why these devices are the ones muted. */
export type PttTargetReason = 'chosen' | 'cable' | 'default'

export interface PttTarget {
  reason: PttTargetReason
  devices: { id: string; name: string }[]
  /** For 'cable': the engine's output it belongs to. */
  engineOutput: string | null
}

/**
 * The recording side of the cable an engine writes to: "CABLE Input (VB-Audio Virtual Cable)" ->
 * "CABLE Output (VB-Audio Virtual Cable)" (also "CABLE-A Input", "Hi-Fi Cable Input"). The engines see
 * names through PortAudio, which may cut them at 31 characters, so a device whose name starts with the
 * expected name counts too. Null when no recording device fits.
 */
export function cableCaptureFor(outputName: string, devices: readonly CaptureDevice[]): CaptureDevice | null {
  if (!/input/i.test(outputName)) return null
  const expected = outputName.replace(/input/i, 'Output').trim().toLowerCase()
  const exact = devices.find((d) => d.name.trim().toLowerCase() === expected)
  if (exact) return exact
  const stem = expected.replace(/\s*\(.*$/, '')
  const prefix = devices.filter((d) => d.name.toLowerCase().startsWith(stem))
  if (prefix.length === 1) return prefix[0] ?? null
  // Cut by PortAudio: the expected name starts the device's name.
  const cut = devices.filter((d) => d.name.toLowerCase().startsWith(expected) || expected.startsWith(d.name.toLowerCase()))
  return cut.length === 1 ? (cut[0] ?? null) : null
}

export type PttTargetResult = { ok: true; target: PttTarget } | { ok: false; problem: 'chosenMissing' | 'cableMissing' | 'noDefault'; name: string }

/** Which recording devices push-to-talk mutes now (see the top of this file). */
export function resolveTarget(device: PttDevice | null, engineOutput: string | null, list: CaptureList): PttTargetResult {
  if (device !== null) {
    const hit = list.devices.find((d) => d.id === device.id)
    if (!hit) return { ok: false, problem: 'chosenMissing', name: device.name }
    return { ok: true, target: { reason: 'chosen', devices: [{ id: hit.id, name: hit.name }], engineOutput: null } }
  }
  if (engineOutput !== null) {
    const cable = cableCaptureFor(engineOutput, list.devices)
    if (!cable) return { ok: false, problem: 'cableMissing', name: engineOutput }
    return { ok: true, target: { reason: 'cable', devices: [{ id: cable.id, name: cable.name }], engineOutput } }
  }
  const ids = [list.defaultId, list.commsId].filter((id, i, all): id is string => id !== null && all.indexOf(id) === i)
  const devices = ids.flatMap((id) => {
    const d = list.devices.find((x) => x.id === id)
    return d ? [{ id: d.id, name: d.name }] : []
  })
  if (devices.length === 0) return { ok: false, problem: 'noDefault', name: '' }
  return { ok: true, target: { reason: 'default', devices, engineOutput: null } }
}

export function sameTarget(a: PttTarget | null, b: PttTarget | null): boolean {
  if (a === null || b === null) return a === b
  return a.reason === b.reason && a.devices.map((d) => d.id).join('\n') === b.devices.map((d) => d.id).join('\n')
}

// ---- the snapshot -----------------------------------------------------------------------------------

export interface PttSnapshot {
  file: PttFile
  loadError: string | null
  safeMode: boolean
  /** The binding is being read (on, and a target found). */
  active: boolean
  /** The microphone is on for the others now. */
  talking: boolean
  /** The devices muted now and why; null while off or when none was found. */
  target: PttTarget | null
  /** Why push-to-talk is on but mutes nothing, in words; null when fine. */
  problem: string | null
  /** The last error (a device that could not be muted or put back), in words. */
  lastError: string | null
  /** Controller slots with a controller (only read when the binding is a controller button). */
  padsConnected: number[]
  /** Debug: how many times the microphone went on, and the last switch's time in ms (the Windows call). */
  presses: number
  lastSwitchMs: number | null
}

/**
 * The output Vizor's own voice engine sends to now, or null when none runs: the microphone engine
 * (micboost) first, then the voice changer (they never run together). A microphone engine without a
 * chosen output uses the cable it lists, as the engine itself does.
 */
export function engineOutputOf(s: { micRunning: boolean; micOutput: string | null; micOutputs: readonly string[] | null; fxRunning: boolean; fxOutput: string | null }): string | null {
  if (s.micRunning) return s.micOutput ?? s.micOutputs?.find((o) => /cable input/i.test(o)) ?? 'CABLE Input'
  if (s.fxRunning) return s.fxOutput ?? 'CABLE Input'
  return null
}
