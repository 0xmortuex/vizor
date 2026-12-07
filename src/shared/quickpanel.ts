/**
 * Quick panel: one hotkey in a game opens a small panel of tiles on top of it (Boost, Crosshair, Microphone,
 * Voice changer, Eye protection, Colour vision, Screen filter). Press the hotkey again or Esc to close it.
 *
 * This module holds what the Overlay page, the panel window and the main process share: quickpanel.json, the
 * tile views, which existing service call a tile makes (`planTile`), the arrow-key moves and the panel's size.
 * No Electron here and no new capability: every action is one the app already had (see `QpAction`).
 *
 * The panel is a normal always-on-top window that never takes the focus (like the soundboard overlay). Its
 * keys (arrows, Enter, Esc) are global shortcuts registered only while it is open, so the game keeps the
 * focus and gets every key back the moment the panel closes.
 */
import { z } from 'zod'
import { acceleratorSchema } from './schemas'
import type { Rect } from './sboverlay'
import type { QuickActionView } from './quick-actions'
import type { AppStatus } from './types'
import { presetFor, VOICEFX_PRESET_IDS, type VoiceFxEffects, type VoiceFxPresetId } from './voicefx-effects'
import type { VisionPreset } from './screen-vision'
import type { VoiceFxPhase } from './voicefx'
import type { OverlayCardLook } from './overlay-look'
import type { Translate } from './i18n'

export const QP_FILE = 'quickpanel.json'
export const QP_FILE_VERSION = 1
/** Default key. The panel starts switched off, so nothing is taken from other programs until it is on. */
export const QP_DEFAULT_HOTKEY = 'CommandOrControl+Shift+Q'
/** How often the open panel reads the state (live tiles) and the window in front (closes when it changes). */
export const QP_POLL_MS = 400

export const QP_TILE_IDS = ['boost', 'crosshair', 'crosshair-next', 'mic', 'voicefx', 'voicefx-prev', 'voicefx-next', 'eye', 'vision', 'filter'] as const
export type QpTileId = (typeof QP_TILE_IDS)[number]
export const qpTileIdSchema = z.enum(QP_TILE_IDS)

/** The keys the open panel takes (global shortcuts while it is open, given back when it closes). */
export const QP_NAV_KEYS = ['Up', 'Down', 'Left', 'Right', 'Enter', 'Escape'] as const
export type QpNavKey = (typeof QP_NAV_KEYS)[number]

const tilesSchema = z
  .array(z.object({ id: qpTileIdSchema, show: z.boolean() }).strict())
  .length(QP_TILE_IDS.length)
  .superRefine((tiles, ctx) => {
    if (new Set(tiles.map((x) => x.id)).size !== tiles.length) ctx.addIssue({ code: 'custom', message: 'a tile is listed twice' })
  })

export const qpFileSchema = z
  .object({
    version: z.literal(QP_FILE_VERSION),
    enabled: z.boolean(),
    hotkey: acceleratorSchema.nullable(),
    /** Every tile once, in the order shown; `show: false` hides it from the panel. */
    tiles: tilesSchema
  })
  .strict()
export type QpFile = z.infer<typeof qpFileSchema>

export function createDefaultQpFile(): QpFile {
  return { version: QP_FILE_VERSION, enabled: false, hotkey: QP_DEFAULT_HOTKEY, tiles: QP_TILE_IDS.map((id) => ({ id, show: true })) }
}

/** What the page may change in one call (the hotkey has its own channel: it is checked against the others). */
export const qpPatchSchema = z.object({ enabled: z.boolean().optional(), tiles: tilesSchema.optional() }).strict()
export type QpPatch = z.infer<typeof qpPatchSchema>

/** The shown tiles, in order. */
export function shownTiles(f: QpFile): QpTileId[] {
  return f.tiles.filter((x) => x.show).map((x) => x.id)
}

/** The tile list with one tile moved up (-1) or down (+1). Raises at the ends. */
export function moveTile(tiles: QpFile['tiles'], id: QpTileId, by: -1 | 1): QpFile['tiles'] {
  const i = tiles.findIndex((x) => x.id === id)
  const j = i + by
  if (i < 0 || j < 0 || j >= tiles.length) throw new Error(`the tile ${id} cannot move ${by < 0 ? 'up' : 'down'}`)
  const out = [...tiles]
  const a = out[i]
  const b = out[j]
  if (!a || !b) throw new Error(`the tile ${id} cannot move`)
  out[i] = b
  out[j] = a
  return out
}

// ---- what the tiles read --------------------------------------------------------------------------

/** Everything the tiles read, gathered by the main process from the services that own it. */
export interface QpInput {
  status: Pick<AppStatus, 'safeMode' | 'boost' | 'runningGames' | 'crosshair'>
  /** The Dashboard's quick-action views (the crosshair toggle and the microphone come from there). */
  quick: readonly QuickActionView[]
  /** The person's saved crosshairs, in order, and the one on screen now (any crosshair id), or null. */
  crosshairs: readonly { id: string; name: string }[]
  crosshairShownId: string | null
  voicefx: { running: boolean; phase: VoiceFxPhase; effects: VoiceFxEffects; error: string | null }
  color: { eyeOn: boolean; visionOn: boolean; visionPreset: VisionPreset; filterOn: boolean; matrixProblem: string | null }
}

/** One existing service call. The main process maps each kind to the service the app already uses for it. */
export type QpAction =
  | { kind: 'boost-apply'; gameId: string; gameName: string }
  | { kind: 'boost-restore' }
  | { kind: 'quick'; id: 'crosshair' | 'mic' }
  | { kind: 'crosshair-show'; id: string }
  | { kind: 'voicefx'; on: boolean }
  | { kind: 'voicefx-preset'; id: VoiceFxPresetId }
  | { kind: 'eye'; on: boolean }
  | { kind: 'vision'; on: boolean }
  | { kind: 'filter'; on: boolean }

export interface QpTileView {
  id: QpTileId
  label: string
  /** The live state in words ("On", "Robot", "Showing: Dot"). */
  state: string
  /** A toggle's state, or null for a one-shot tile (next crosshair, next preset). */
  on: boolean | null
  available: boolean
  /** Why it cannot be used now, or null. */
  reason: string | null
}

export interface QpTile {
  view: QpTileView
  /** What Enter / a click on it does now, or null when it is not available. */
  action: QpAction | null
}

const onOff = (on: boolean, t: Translate): string => (on ? t('quickpanel.state.on') : t('quickpanel.state.off'))

function stepPreset(effects: VoiceFxEffects, by: -1 | 1): VoiceFxPresetId {
  const cur = presetFor(effects)
  const n = VOICEFX_PRESET_IDS.length
  // "Own settings" (no preset matches): next is the first preset, previous the last.
  const i = cur === 'custom' ? (by === 1 ? 0 : n - 1) : (VOICEFX_PRESET_IDS.indexOf(cur) + by + n) % n
  const id = VOICEFX_PRESET_IDS[i]
  if (id === undefined) throw new Error('no voice changer preset')
  return id
}

/** The saved crosshair after the one on screen (the first when none of them is on screen). */
export function nextSavedCrosshair(saved: readonly { id: string; name: string }[], shownId: string | null): { id: string; name: string } | null {
  if (saved.length === 0) return null
  const i = shownId === null ? -1 : saved.findIndex((c) => c.id === shownId)
  return saved[(i + 1) % saved.length] ?? null
}

/** One tile: what it shows and which existing call it makes. Pure. */
export function planTile(id: QpTileId, x: QpInput, t: Translate): QpTile {
  const label = t(`quickpanel.tile.${id}`)
  const make = (state: string, on: boolean | null, action: QpAction | null, reason: string | null = null): QpTile => ({
    view: { id, label, state, on, available: action !== null, reason: action === null ? (reason ?? t('quickpanel.reason.notNow')) : null },
    action
  })
  switch (id) {
    case 'boost': {
      const active = x.status.boost.active
      if (active) return make(t('quickpanel.state.boosting', { game: active.gameName }), true, { kind: 'boost-restore' })
      // As the voice command "boost on": only a clear match, and only when exactly one game runs.
      const games = x.status.runningGames.filter((g) => g.weak !== true)
      const game = games[0]
      if (games.length === 0 || !game) return make(t('quickpanel.state.off'), false, null, t('quickpanel.reason.noGame'))
      if (games.length > 1) return make(t('quickpanel.state.off'), false, null, t('quickpanel.reason.severalGames'))
      return make(t('quickpanel.state.ready', { game: game.name }), false, { kind: 'boost-apply', gameId: game.gameId, gameName: game.name })
    }
    case 'crosshair':
    case 'mic': {
      const v = x.quick.find((q) => q.id === id)
      if (!v) return make(t('quickpanel.state.unavailable'), null, null, id === 'mic' ? t('quickpanel.reason.noMic') : null)
      return make(v.stateText, v.on, v.available ? { kind: 'quick', id } : null, v.unavailableReason)
    }
    case 'crosshair-next': {
      const next = nextSavedCrosshair(x.crosshairs, x.crosshairShownId)
      const shown = x.crosshairs.find((c) => c.id === x.crosshairShownId)
      if (!next) return make(t('quickpanel.state.noneSaved'), null, null, t('quickpanel.reason.noSaved'))
      return make(shown ? shown.name : t('quickpanel.state.nextIs', { name: next.name }), null, { kind: 'crosshair-show', id: next.id })
    }
    case 'voicefx': {
      const v = x.voicefx
      const busy = v.phase === 'starting' || v.phase === 'stopping' || v.phase === 'restarting'
      if (busy) return make(t('quickpanel.state.working'), v.running, null, t('quickpanel.reason.vfxBusy'))
      return make(v.running ? t('quickpanel.state.on') : v.error ? t('quickpanel.state.problem') : t('quickpanel.state.off'), v.running, { kind: 'voicefx', on: !v.running })
    }
    case 'voicefx-prev':
    case 'voicefx-next': {
      const cur = presetFor(x.voicefx.effects)
      const target = stepPreset(x.voicefx.effects, id === 'voicefx-next' ? 1 : -1)
      const state = cur === 'custom' ? t('audio.vfx.preset.custom') : t(`audio.vfx.preset.${cur}`)
      return make(state, null, { kind: 'voicefx-preset', id: target })
    }
    case 'eye':
      return make(onOff(x.color.eyeOn, t), x.color.eyeOn, { kind: 'eye', on: !x.color.eyeOn })
    case 'vision': {
      const c = x.color
      const state = c.visionOn ? t(`screen.vision.preset.${c.visionPreset}`) : t('quickpanel.state.off')
      return make(state, c.visionOn, { kind: 'vision', on: !c.visionOn })
    }
    case 'filter':
      return make(onOff(x.color.filterOn, t), x.color.filterOn, { kind: 'filter', on: !x.color.filterOn })
  }
}

/** The shown tiles, in order. */
export function planTiles(f: QpFile, x: QpInput, t: Translate): QpTile[] {
  return shownTiles(f).map((id) => planTile(id, x, t))
}

// ---- moving with the arrow keys -------------------------------------------------------------------

/** The tile the arrow key moves to: left/right go along the row (and wrap), up/down a whole row (stay at the edge). */
export function moveFocus(index: number, key: 'Up' | 'Down' | 'Left' | 'Right', count: number, columns: number): number {
  if (count <= 0) return 0
  const i = Math.min(Math.max(index, 0), count - 1)
  switch (key) {
    case 'Left':
      return (i - 1 + count) % count
    case 'Right':
      return (i + 1) % count
    case 'Up':
      return i - columns >= 0 ? i - columns : i
    case 'Down':
      return i + columns < count ? i + columns : Math.floor(i / columns) < Math.floor((count - 1) / columns) ? count - 1 : i
  }
}

// ---- the window ---------------------------------------------------------------------------------

export const QP_TILE = { width: 148, height: 88 } as const
const GAP = 8
const PADDING = 12
const HEADER = 30
const FOOTER = 34
export const QP_MAX_COLUMNS = 5

/** The panel's columns and pixel size (DIP) for this many tiles. */
export function panelSize(count: number): { columns: number; width: number; height: number } {
  const columns = Math.max(1, Math.min(QP_MAX_COLUMNS, count))
  const rows = Math.max(1, Math.ceil(count / columns))
  return {
    columns,
    width: PADDING * 2 + columns * QP_TILE.width + (columns - 1) * GAP,
    height: PADDING * 2 + HEADER + FOOTER + rows * QP_TILE.height + (rows - 1) * GAP
  }
}

/** Centred on the game's display, a little above the middle (so the crosshair area stays visible below it). */
export function placePanel(area: Rect, width: number, height: number): Rect {
  const x = Math.round(area.x + (area.width - width) / 2)
  const y = Math.round(area.y + Math.max(24, (area.height - height) / 2 - area.height * 0.12))
  return { x, y, width, height }
}

/** What the panel window draws. */
export interface QpView {
  tiles: QpTileView[]
  /** The tile the arrow keys are on. */
  focus: number
  columns: number
  /** Tiles waiting for their action. */
  busy: QpTileId[]
  /** The last result in words, or null. */
  message: { text: string; tone: 'ok' | 'error' } | null
  /** Opened from the page (no hotkey, no keys taken). */
  preview: boolean
  hotkey: string | null
}

export interface QpWindowPayload {
  view: QpView
  look: OverlayCardLook
}

/** What the panel window's preload puts on window.quickPanel. */
export interface QpWindowApi {
  activate(tileId: string): void
  close(): void
  onView(listener: (payload: QpWindowPayload) => void): () => void
}

// ---- what the page draws ------------------------------------------------------------------------

export type QpHideReason = 'hotkey' | 'escape' | 'focus-moved' | 'turned-off' | 'hotkey-changed' | 'closed' | 'shutdown'

export interface QpDiagnostics {
  opens: number
  lastShownAt: string | null
  lastHiddenAt: string | null
  lastHideReason: QpHideReason | null
  foregroundBefore: number | null
  foregroundWhileShown: number | null
  /** The game kept the focus while the panel was open (null: could not be told). */
  focusKept: boolean | null
  bounds: Rect | null
  /** The arrow, Enter and Esc keys taken while open, and the ones Windows refused. */
  navRegistered: string[]
  navProblems: string[]
  lastAction: { tileId: QpTileId; kind: QpAction['kind'] | null; via: 'key' | 'mouse'; at: string; error: string | null } | null
  focusable: false
  pollMs: number
}

export interface QpSnapshot {
  file: QpFile
  hotkeyActive: boolean
  /** Why the hotkey is not active, or null. */
  hotkeyProblem: string | null
  /** The key is one Windows or a common program already uses (it still works; the other program loses it). */
  hotkeyWarning: string | null
  visible: boolean
  safeMode: boolean
  loadError: string | null
  /** Every tile's live view (shown or not), for the page. */
  tiles: QpTileView[]
  diag: QpDiagnostics
}
