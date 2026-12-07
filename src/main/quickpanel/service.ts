/**
 * The quick panel (Overlay page), behind the IPC channels quickpanel:*. Owns quickpanel.json, the toggle
 * hotkey, the arrow / Enter / Esc keys while the panel is open, and the diagnostics the Debug level shows.
 *
 *   press the hotkey -> the window is shown without taking the focus (showInactive, never focusable) and the
 *                       arrow keys, Enter and Esc are registered as global shortcuts;
 *   arrows / Enter   -> move between the tiles / run the tile (or click a tile with the mouse);
 *   hotkey again,    -> the window is hidden and every key is given back. The panel also closes when another
 *   Esc, or another     window comes to the front (an Alt+Tab), so the keys are never held for a game that
 *   window in front     is not in front.
 *
 * Toggle, not hold: moving with the arrows and pressing Enter while holding Ctrl+Shift+Q is awkward, and with
 * the modifiers held the arrow keys would arrive as Ctrl+Shift+arrow. The window never takes the focus either
 * way, so the game keeps its input; while the panel is open only the six panel keys are taken from it.
 *
 * Every tile calls a service the app already has (QpAction -> deps.execute). Everything that touches the
 * system is injected (window, front window, shortcuts, timers): tests use fakes. In safe mode no key is
 * registered; the page's "Show the panel" still opens it and the tiles work against the safe-mode backends.
 */
import { knownCombo } from '../../shared/hotkey-registry'
import {
  createDefaultQpFile,
  moveFocus,
  panelSize,
  placePanel,
  planTile,
  planTiles,
  QP_FILE_VERSION,
  QP_NAV_KEYS,
  QP_POLL_MS,
  QP_TILE_IDS,
  qpFileSchema,
  type QpAction,
  type QpDiagnostics,
  type QpFile,
  type QpHideReason,
  type QpInput,
  type QpNavKey,
  type QpPatch,
  type QpSnapshot,
  type QpTileId,
  type QpView
} from '../../shared/quickpanel'
import type { Rect } from '../../shared/sboverlay'
import { normalizeAccelerator, prettyAccelerator, reservedReason, type AppHotkey } from '../../shared/sound-hotkeys'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const QP_SPEC: VersionedFileSpec<QpFile> = {
  label: 'quickpanel.json',
  version: QP_FILE_VERSION,
  schema: qpFileSchema,
  migrations: {},
  createDefault: createDefaultQpFile
}

export interface QpRegistrar {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

/** The panel window. show() must not take the focus. */
export interface QpWindowPort {
  show(bounds: Rect, view: QpView): void
  update(view: QpView): void
  hide(): void
  /** Make the window ahead of the first press (the hotkey was registered). */
  warm(): void
}

export interface QpTimers {
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
}

export interface QpDeps {
  filePath: string
  safeMode: boolean
  /** A reason no key is registered (safe mode), or null. */
  hotkeysOff: string | null
  registrar: QpRegistrar
  /** Keys the rest of the app owns, named for a sentence. */
  others: () => AppHotkey[]
  /** What the tiles show, read from the services that own it. */
  read: () => QpInput
  /** Run one tile's call on the service the app already uses for it. */
  execute: (action: QpAction) => Promise<void>
  window: QpWindowPort
  /** The bounds (DIP) of the display the game is on. */
  displayArea: () => Rect
  /** The process id of the window in front, or null when there is none. */
  foreground: () => number | null
  push: (snapshot: QpSnapshot) => void
  reportError: (message: string) => void
  timers?: QpTimers
  now?: () => Date
}

const realTimers: QpTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>)
}

function emptyDiag(): QpDiagnostics {
  return {
    opens: 0,
    lastShownAt: null,
    lastHiddenAt: null,
    lastHideReason: null,
    foregroundBefore: null,
    foregroundWhileShown: null,
    focusKept: null,
    bounds: null,
    navRegistered: [],
    navProblems: [],
    lastAction: null,
    focusable: false,
    pollMs: QP_POLL_MS
  }
}

interface Shown {
  mode: 'hotkey' | 'preview'
  focus: number
  busy: Set<QpTileId>
  message: QpView['message']
  /** The view last sent to the window (JSON), to send only changes. */
  sent: string
}

export class QuickPanelService {
  private readonly store: VersionedStore<QpFile>
  private readonly timers: QpTimers
  private registeredKey: string | null = null
  private hotkeyProblem: string | null = null
  private navKeys: string[] = []
  private shown: Shown | null = null
  private poll: unknown = null
  private diag: QpDiagnostics = emptyDiag()

  constructor(private readonly d: QpDeps) {
    this.store = VersionedStore.open(d.filePath, QP_SPEC)
    this.timers = d.timers ?? realTimers
  }

  private now(): Date {
    return this.d.now ? this.d.now() : new Date()
  }

  // ---- state -------------------------------------------------------------------------------------

  snapshot(): QpSnapshot {
    const file = this.store.get()
    const input = this.d.read()
    return {
      file,
      hotkeyActive: this.registeredKey !== null,
      hotkeyProblem: this.hotkeyProblem,
      hotkeyWarning: file.hotkey === null ? null : this.keyWarning(file.hotkey),
      visible: this.shown !== null,
      safeMode: this.d.safeMode,
      loadError: this.store.loadError,
      tiles: QP_TILE_IDS.map((id) => planTile(id, input, t).view),
      diag: structuredClone(this.diag)
    }
  }

  private push(): QpSnapshot {
    const s = this.snapshot()
    this.d.push(s)
    return s
  }

  /** The keys this feature holds, for the other features' conflict checks. Only while it is on. */
  ownHotkeysNamed(): AppHotkey[] {
    const f = this.store.get()
    return f.enabled && f.hotkey !== null ? [{ name: t('quickpanel.hotkeyName'), accelerator: f.hotkey }] : []
  }

  /** corekeys: the keys the open panel takes (arrows, Enter, Esc; as the hotkey list counts them). Only while it is on. */
  navKeysNamed(): AppHotkey[] {
    const f = this.store.get()
    return f.enabled && f.hotkey !== null ? QP_NAV_KEYS.map((key) => ({ name: t('quickpanel.navName'), accelerator: key })) : []
  }

  // ---- settings ------------------------------------------------------------------------------------

  set(patch: QpPatch): QpSnapshot {
    const before = this.store.get()
    const next = this.store.update((f) => ({ ...f, ...patch }))
    if (before.enabled !== next.enabled) {
      if (!next.enabled && this.shown) this.hide('turned-off')
      this.applyHotkey()
    } else if (this.shown) {
      // The tiles changed: the focus stays inside the new list.
      this.shown.focus = Math.min(this.shown.focus, Math.max(0, next.tiles.filter((x) => x.show).length - 1))
      this.refresh(true)
    }
    return this.push()
  }

  /** Why `accel` cannot be the panel's hotkey, or null. */
  private keyProblem(accel: string): string | null {
    const reserved = reservedReason(accel, t)
    if (reserved) return reserved
    const key = prettyAccelerator(accel)
    const n = normalizeAccelerator(accel)
    const hit = this.d.others().find((o) => normalizeAccelerator(o.accelerator) === n)
    return hit ? t('quickpanel.err.keyUsedBy', { key, name: hit.name }) : null
  }

  /** A combination Windows or a common program already uses (the hotkey registry's list), in words. */
  private keyWarning(accel: string): string | null {
    const combo = knownCombo(accel)
    return combo === null ? null : t('quickpanel.warn.known', { key: prettyAccelerator(accel), what: t(`hotkeys.known.${combo}`) })
  }

  /** Set or clear the hotkey. Raises with the reason when the key is reserved or another Vizor action uses it. */
  setHotkey(accelerator: string | null): QpSnapshot {
    if (accelerator !== null) {
      const reason = this.keyProblem(accelerator)
      if (reason) throw new Error(reason)
    }
    if (this.shown) this.hide('hotkey-changed')
    this.store.update((f) => ({ ...f, hotkey: accelerator }))
    this.applyHotkey()
    return this.push()
  }

  /** Register the key again. Call after anything that clears every global shortcut. */
  applyHotkey(): void {
    // Whatever cleared the shortcuts also took the panel keys of an open panel.
    if (this.shown) this.hide('hotkey-changed')
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
    this.hotkeyProblem = null
    const f = this.store.get()
    if (!f.enabled || f.hotkey === null) {
      this.push()
      return
    }
    if (this.d.hotkeysOff !== null) {
      this.hotkeyProblem = this.d.hotkeysOff
      this.push()
      return
    }
    const problem = this.keyProblem(f.hotkey)
    if (problem) this.hotkeyProblem = problem
    else if (this.d.registrar.register(f.hotkey, () => this.press())) {
      this.registeredKey = f.hotkey
      this.d.window.warm()
    } else this.hotkeyProblem = t('quickpanel.err.taken', { key: prettyAccelerator(f.hotkey) })
    this.push()
  }

  resetBroken(): QpSnapshot {
    this.store.resetBroken()
    this.applyHotkey()
    return this.push()
  }

  // ---- opening and closing -----------------------------------------------------------------------

  /** The hotkey: open the panel, or close it when it is open. */
  press(): void {
    if (this.shown) {
      this.hide('hotkey')
      return
    }
    try {
      this.show('hotkey')
    } catch (err) {
      this.d.reportError(t('quickpanel.err.show', { error: (err as Error).message }))
    }
  }

  // pad: begin (cheap reads for the controller's polling loop, pad-service.ts)
  isEnabled(): boolean {
    return this.store.loadError === null && this.store.get().enabled
  }

  isOpen(): boolean {
    return this.shown !== null
  }
  // pad: end

  /** The page's "Show the panel" (no keys taken), or its "Close". */
  openFromPage(open: boolean): QpSnapshot {
    if (open && !this.shown) this.show('preview')
    else if (!open && this.shown) this.hide('closed')
    return this.push()
  }

  /** The panel's own close button. */
  closeFromWindow(): void {
    if (this.shown) this.hide('closed')
  }

  private view(): QpView {
    const s = this.shown
    const f = this.store.get()
    const tiles = planTiles(f, this.d.read(), t).map((x) => x.view)
    return {
      tiles,
      focus: s ? Math.min(s.focus, Math.max(0, tiles.length - 1)) : 0,
      columns: panelSize(tiles.length).columns,
      busy: s ? [...s.busy] : [],
      message: s?.message ?? null,
      preview: s?.mode === 'preview',
      hotkey: f.hotkey
    }
  }

  private show(mode: Shown['mode']): void {
    const f = this.store.get()
    const count = f.tiles.filter((x) => x.show).length
    const size = panelSize(count)
    const bounds = placePanel(this.d.displayArea(), size.width, size.height)
    const before = this.readForeground()
    this.shown = { mode, focus: 0, busy: new Set(), message: null, sent: '' }
    this.diag = {
      ...this.diag,
      opens: this.diag.opens + 1,
      lastShownAt: this.now().toISOString(),
      foregroundBefore: before,
      foregroundWhileShown: null,
      focusKept: null,
      bounds,
      navRegistered: [],
      navProblems: []
    }
    const view = this.view()
    this.shown.sent = JSON.stringify(view)
    this.d.window.show(bounds, view)
    if (mode === 'hotkey' && this.d.hotkeysOff === null) this.registerNav()
    let first = true
    this.poll = this.timers.setInterval(() => {
      if (first) {
        first = false
        this.checkFocus()
      }
      this.tick()
    }, QP_POLL_MS)
    this.push()
  }

  private registerNav(): void {
    for (const key of QP_NAV_KEYS) {
      if (this.d.registrar.register(key, () => this.key(key))) {
        this.navKeys.push(key)
        this.diag.navRegistered.push(key)
      } else this.diag.navProblems.push(t('quickpanel.err.navTaken', { key }))
    }
  }

  private readForeground(): number | null {
    try {
      return this.d.foreground()
    } catch (err) {
      this.d.reportError(t('quickpanel.err.foreground', { error: (err as Error).message }))
      return null
    }
  }

  private checkFocus(): void {
    const now = this.readForeground()
    this.diag.foregroundWhileShown = now
    this.diag.focusKept = this.diag.foregroundBefore === null || now === null ? null : this.diag.foregroundBefore === now
    this.push()
  }

  /** One poll: another window came to the front (close and give the keys back), else redraw what changed. */
  private tick(): void {
    if (!this.shown) return
    const before = this.diag.foregroundBefore
    if (this.shown.mode === 'hotkey' && before !== null) {
      const now = this.readForeground()
      if (now !== null && now !== before) {
        this.hide('focus-moved')
        return
      }
    }
    this.refresh(false)
  }

  private hide(reason: QpHideReason): void {
    if (this.poll !== null) this.timers.clearInterval(this.poll)
    this.poll = null
    for (const k of this.navKeys) this.d.registrar.unregister(k)
    this.navKeys = []
    this.shown = null
    this.d.window.hide()
    this.diag.lastHiddenAt = this.now().toISOString()
    this.diag.lastHideReason = reason
    this.push()
  }

  /** Send the window the view when it changed (or always when `force`). */
  private refresh(force: boolean): void {
    if (!this.shown) return
    const view = this.view()
    const json = JSON.stringify(view)
    if (!force && json === this.shown.sent) return
    this.shown.sent = json
    this.d.window.update(view)
  }

  /** The app's theme, font or style changed: redraw an open panel in it. */
  lookChanged(): void {
    this.refresh(true)
  }

  // ---- keys and tiles ----------------------------------------------------------------------------

  /** One of the panel keys (a global shortcut while the panel is open). */
  key(k: QpNavKey): void {
    const s = this.shown
    if (!s) return
    if (k === 'Escape') {
      this.hide('escape')
      return
    }
    const view = this.view()
    if (k === 'Enter') {
      const tile = view.tiles[view.focus]
      if (tile) this.activate(tile.id, 'key').catch((err: unknown) => this.d.reportError((err as Error).message))
      return
    }
    s.focus = moveFocus(view.focus, k, view.tiles.length, view.columns)
    this.refresh(false)
  }

  /**
   * A tile was picked (Enter, or a click in the panel window with a validated id). The tile's call runs on its
   * service; a failure is shown in the panel and reported, never swallowed. Raises when the tile is not on the panel.
   */
  async activate(tileId: QpTileId, via: 'key' | 'mouse'): Promise<void> {
    const s = this.shown
    if (!s) throw new Error(t('quickpanel.err.notOpen'))
    const shownIds = this.store.get().tiles.filter((x) => x.show).map((x) => x.id)
    const index = shownIds.indexOf(tileId)
    if (index < 0) throw new Error(t('quickpanel.err.notOnPanel'))
    s.focus = index
    if (s.busy.has(tileId)) return // a double press: the first one is doing the work
    const tile = planTile(tileId, this.d.read(), t)
    const at = this.now().toISOString()
    if (tile.action === null) {
      const text = tile.view.reason ?? t('quickpanel.reason.notNow')
      s.message = { text: t('quickpanel.msg.cannot', { tile: tile.view.label, reason: text }), tone: 'error' }
      this.diag.lastAction = { tileId, kind: null, via, at, error: text }
      this.refresh(false)
      this.push()
      return
    }
    s.busy.add(tileId)
    s.message = null
    this.refresh(false)
    let error: string | null = null
    try {
      await this.d.execute(tile.action)
    } catch (err) {
      error = (err as Error).message
      this.d.reportError(t('quickpanel.err.action', { tile: tile.view.label, error }))
    }
    this.diag.lastAction = { tileId, kind: tile.action.kind, via, at, error }
    // The panel may have been closed meanwhile; the result is still in the diagnostics and (on failure) reported.
    if (this.shown === s) {
      s.busy.delete(tileId)
      s.message = error === null ? { text: t('quickpanel.msg.done', { tile: tile.view.label }), tone: 'ok' } : { text: t('quickpanel.msg.failed', { tile: tile.view.label, error }), tone: 'error' }
      this.refresh(false)
    }
    this.push()
  }

  shutdown(): void {
    if (this.shown) this.hide('shutdown')
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
  }
}
