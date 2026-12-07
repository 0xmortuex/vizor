/**
 * One list of every Vizor hotkey (hotkeys: Settings › Keyboard shortcuts). Each feature keeps its own
 * setting and registers its own keys; it only reports them here. This file is pure: the main process
 * collects the reports (src/main/hotkey-registry.ts) and adds what Windows said to each registration.
 *
 * Conflicts found:
 * - two Vizor actions on the same keys (Ctrl/Control/CommandOrControl, letter case and modifier order
 *   do not matter);
 * - a key Windows refused (globalShortcut.register returned false): another program already holds it;
 * - a combination Windows or a common program already uses (KNOWN_COMBOS below).
 */
import { normalizeAccelerator } from './sound-hotkeys'
import { digitAccelerators } from './sboverlay' // corekeys

export const HOTKEY_FEATURES = ['overlay', 'crosshair', 'gamma', 'screen', 'quick', 'quickpanel' /* quickpanel */, 'sounds', 'sboverlay', 'voicefx', 'voice', 'app', 'obs'] as const // obs
export type HotkeyFeature = (typeof HOTKEY_FEATURES)[number]

/** global = registered with Windows (works in a game); app = only while Vizor's window has the focus. */
export type HotkeyScope = 'global' | 'app'

/** What a feature reports for one of its hotkeys. */
export interface HotkeyReport {
  /** Unique over the list, e.g. "overlay.toggle" or "sounds.sound:<id>". */
  id: string
  feature: HotkeyFeature
  /** i18n key of the action ("Show or hide the overlay"); `labelVars` fill it (a sound's name). */
  label: string
  labelVars?: Record<string, string>
  /** As stored in the feature's settings, e.g. "CommandOrControl+Shift+S". */
  accelerator: string
  scope: HotkeyScope
  /** The feature wants the key now (its switch is on). */
  enabled: boolean
  /** The feature's own reason the key is not active (in words), or null. */
  problem: string | null
  /** The search entry (src/renderer/src/search) of the feature's own setting for this key; null = fixed key. */
  settingId: string | null
  /** More keys this action takes while it runs (the soundboard overlay's number keys while it is held). */
  alsoUses?: string[]
  /**
   * hotkeyedit: the key can be changed right in the list (through the feature's own setter, see
   * src/main/hotkey-registry.ts); 'change-or-clear' can also be turned off. Absent: read-only (a fixed key).
   */
  edit?: HotkeyEdit
}

/** hotkeyedit: how a row can be edited in the list. */
export type HotkeyEdit = 'change' | 'change-or-clear'

/**
 * registered: Windows took it. failed: Windows refused it (another program holds it). blocked: the feature did
 * not ask (a clash, a game must run first; see `problem`). safe-mode: safe mode registers nothing. off: the
 * feature is off. in-app: a key inside Vizor's window, nothing to register.
 */
export type HotkeyRegistration = 'registered' | 'failed' | 'blocked' | 'safe-mode' | 'off' | 'in-app'

export type HotkeyConflict =
  | { kind: 'duplicate'; with: string[] }
  | { kind: 'taken' }
  | { kind: 'known'; combo: KnownComboId }

export interface HotkeyRow extends HotkeyReport {
  /** Normalised ("Ctrl+Shift+S"), the form conflicts are compared in. */
  normalized: string
  registration: HotkeyRegistration
  conflicts: HotkeyConflict[]
}

/** What Windows answered for one accelerator (the main process records every register call). */
export interface RegistrationRecord {
  accelerator: string
  ok: boolean
  /** ms since the epoch. */
  at: number
}

export interface HotkeyOverview {
  rows: HotkeyRow[]
  safeMode: boolean
  /** Rows with at least one conflict. */
  conflictCount: number
  /** Debug: every register call Windows answered since the shortcuts were last cleared. */
  records: RegistrationRecord[]
}

// ---- normalising --------------------------------------------------------------------------------

/** Names Electron accepts for the same key. */
const KEY_ALIASES: Record<string, string> = { ESCAPE: 'ESC', RETURN: 'ENTER', DEL: 'DELETE', INS: 'INSERT', '~': '`' }

/** "shift+control+s" and "CommandOrControl+Shift+S" are both "Ctrl+Shift+S". */
export function normalizeHotkey(accel: string): string {
  const parts = normalizeAccelerator(accel).split('+')
  const key = parts.pop() ?? ''
  return [...parts, KEY_ALIASES[key] ?? key].join('+')
}

const CAP_NAMES: Record<string, string> = { Super: 'Win', ESC: 'Esc', DELETE: 'Delete', ENTER: 'Enter', INSERT: 'Insert', TAB: 'Tab', SPACE: 'Space', PRINTSCREEN: 'PrtSc', PAGEUP: 'PgUp', PAGEDOWN: 'PgDn', HOME: 'Home', END: 'End', BACKSPACE: 'Backspace', PLUS: '+', UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' }

/** The key caps to draw: "CommandOrControl+Shift+S" -> ["Ctrl", "Shift", "S"]. */
export function keyCaps(accel: string): string[] {
  return normalizeHotkey(accel)
    .split('+')
    .filter((p) => p !== '')
    .map((p) => CAP_NAMES[p] ?? (p.length > 3 && !/^F\d+$/.test(p) ? p.charAt(0) + p.slice(1).toLowerCase() : p))
}

// ---- well-known combinations --------------------------------------------------------------------

/**
 * A short, documented list of combinations Windows or a common program already uses by default. A global
 * Vizor hotkey on one of them takes it away from that program while Vizor runs.
 *
 * Sources: Windows keyboard shortcuts (support.microsoft.com "Keyboard shortcuts in Windows"); Steam
 * (Settings › In game: overlay Shift+Tab, screenshot F12); NVIDIA app / GeForce Experience overlay (Alt+Z,
 * Alt+F9 record, Alt+F10 instant replay, Alt+F1 screenshot); AMD Software (Alt+R); Discord's default keybinds
 * (Ctrl+Shift+M mute, Ctrl+Shift+D deafen, Shift+` overlay lock). OBS Studio ships with no hotkeys set, so it
 * has nothing to list. Any combination with the Windows key is treated as Windows'.
 */
export const KNOWN_COMBOS = [
  { id: 'altTab', keys: 'Alt+TAB', owner: 'windows' },
  { id: 'altF4', keys: 'Alt+F4', owner: 'windows' },
  { id: 'ctrlAltDel', keys: 'Ctrl+Alt+DELETE', owner: 'windows' },
  { id: 'taskManager', keys: 'Ctrl+Shift+ESC', owner: 'windows' },
  { id: 'startMenu', keys: 'Ctrl+ESC', owner: 'windows' },
  { id: 'printScreen', keys: 'PRINTSCREEN', owner: 'windows' },
  { id: 'saveAs', keys: 'Ctrl+Shift+S', owner: 'apps' },
  { id: 'copy', keys: 'Ctrl+C', owner: 'apps' },
  { id: 'paste', keys: 'Ctrl+V', owner: 'apps' },
  { id: 'cut', keys: 'Ctrl+X', owner: 'apps' },
  { id: 'selectAll', keys: 'Ctrl+A', owner: 'apps' },
  { id: 'undo', keys: 'Ctrl+Z', owner: 'apps' },
  { id: 'redo', keys: 'Ctrl+Y', owner: 'apps' },
  { id: 'save', keys: 'Ctrl+S', owner: 'apps' },
  { id: 'find', keys: 'Ctrl+F', owner: 'apps' },
  { id: 'steamOverlay', keys: 'Shift+TAB', owner: 'steam' },
  { id: 'steamScreenshot', keys: 'F12', owner: 'steam' },
  { id: 'nvidiaOverlay', keys: 'Alt+Z', owner: 'nvidia' },
  { id: 'nvidiaRecord', keys: 'Alt+F9', owner: 'nvidia' },
  { id: 'nvidiaReplay', keys: 'Alt+F10', owner: 'nvidia' },
  { id: 'nvidiaScreenshot', keys: 'Alt+F1', owner: 'nvidia' },
  { id: 'amdOverlay', keys: 'Alt+R', owner: 'amd' },
  { id: 'discordMute', keys: 'Ctrl+Shift+M', owner: 'discord' },
  { id: 'discordDeafen', keys: 'Ctrl+Shift+D', owner: 'discord' },
  { id: 'discordOverlayLock', keys: 'Shift+`', owner: 'discord' },
  { id: 'winKey', keys: 'Super', owner: 'windows' }
] as const

export type KnownComboId = (typeof KNOWN_COMBOS)[number]['id']

/** The well-known combination these keys are, or null. */
export function knownCombo(accel: string): KnownComboId | null {
  const n = normalizeHotkey(accel)
  if (n.split('+').includes('Super')) return 'winKey'
  return KNOWN_COMBOS.find((c) => c.id !== 'winKey' && c.keys === n)?.id ?? null
}

// ---- building the list --------------------------------------------------------------------------

/** Every key a row holds while it is active, normalised. */
function heldKeys(r: HotkeyReport): string[] {
  return [r.accelerator, ...(r.alsoUses ?? [])].map(normalizeHotkey)
}

function registrationOf(r: HotkeyReport, record: RegistrationRecord | undefined, safeMode: boolean): HotkeyRegistration {
  if (r.scope === 'app') return 'in-app'
  if (!r.enabled) return 'off'
  if (record && !record.ok) return 'failed'
  if (record?.ok && r.problem === null) return 'registered'
  if (safeMode) return 'safe-mode'
  return 'blocked'
}

/**
 * The list the Settings card draws. `records` are Windows' answers (latest per accelerator wins); in safe mode
 * nothing is registered, so a row without a failed record is "safe-mode".
 */
export function buildOverview(reports: readonly HotkeyReport[], records: readonly RegistrationRecord[], safeMode: boolean): HotkeyOverview {
  const ids = new Set<string>()
  for (const r of reports) {
    if (ids.has(r.id)) throw new Error(`Hotkey id reported twice: ${r.id}`)
    ids.add(r.id)
  }
  const byAccel = new Map<string, RegistrationRecord>()
  for (const rec of records) byAccel.set(normalizeHotkey(rec.accelerator), rec)

  const active = reports.filter((r) => r.enabled)
  const rows: HotkeyRow[] = reports.map((r) => {
    const normalized = normalizeHotkey(r.accelerator)
    const registration = registrationOf(r, byAccel.get(normalized), safeMode)
    const conflicts: HotkeyConflict[] = []
    if (r.enabled) {
      const mine = new Set(heldKeys(r))
      const others = active.filter((o) => o.id !== r.id && heldKeys(o).some((k) => mine.has(k))).map((o) => o.id)
      if (others.length > 0) conflicts.push({ kind: 'duplicate', with: others })
    }
    if (registration === 'failed') conflicts.push({ kind: 'taken' })
    if (r.scope === 'global' && r.enabled) {
      const combo = knownCombo(r.accelerator)
      if (combo) conflicts.push({ kind: 'known', combo })
    }
    return { ...r, normalized, registration, conflicts }
  })
  return { rows, safeMode, conflictCount: rows.filter((r) => r.conflicts.length > 0).length, records: [...records] }
}

/** corekeys: the soundboard overlay's hold-key row (src/main/hotkey-registry.ts sboReports), whose number keys follow its modifiers. */
export const SBO_HOLD_ID = 'sboverlay.hold'

/** hotkeyedit: what saving `accelerator` on row `id` would run into, found by the same checks as the list. */
export interface KeyPreview {
  /** Other Vizor actions on these keys (the row ids). */
  clashes: string[]
  /** A combination Windows or a common program uses (global keys only). */
  known: KnownComboId | null
}

/**
 * hotkeyedit: runs the list's own conflict detection (buildOverview) on the rows as they would be with the new
 * keys. The edited row counts as on, so a feature that is off is still warned before it is turned on.
 * corekeys: the soundboard overlay's hold key takes its modifiers with the pads' number keys, so those are
 * worked out again from the new keys (as many as it has now).
 */
export function previewKey(rows: readonly HotkeyRow[], id: string, accelerator: string): KeyPreview {
  if (!rows.some((r) => r.id === id)) throw new Error(`No hotkey with the id ${id}`)
  // A row is a report with more fields; buildOverview sets those fields again.
  const reports: HotkeyReport[] = rows.map((r) => (r.id === id ? { ...r, accelerator, enabled: true, ...(r.id === SBO_HOLD_ID ? { alsoUses: digitAccelerators(accelerator, r.alsoUses?.length ?? 0).map((d) => d.accelerator) } : {}) } : r))
  const row = buildOverview(reports, [], false).rows.find((r) => r.id === id)
  if (!row) throw new Error(`No hotkey with the id ${id}`)
  const clashes = row.conflicts.flatMap((c) => (c.kind === 'duplicate' ? c.with : []))
  const known = row.conflicts.find((c) => c.kind === 'known')
  return { clashes, known: known?.kind === 'known' ? known.combo : null }
}

/** The rows grouped by feature, in HOTKEY_FEATURES order; features without a row are left out. */
export function groupByFeature(rows: readonly HotkeyRow[]): { feature: HotkeyFeature; rows: HotkeyRow[] }[] {
  return HOTKEY_FEATURES.map((feature) => ({ feature, rows: rows.filter((r) => r.feature === feature) })).filter((g) => g.rows.length > 0)
}
