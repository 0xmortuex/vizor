/**
 * The soundboard overlay (Audio page, Soundboard tab), behind the IPC channels sboverlay:*.
 * Owns sboverlay.json, the hold-to-show hotkey, the number keys while it is held, and the
 * diagnostics the Debug level shows.
 *
 *   press the hotkey  -> the window is shown without taking the focus (showInactive, never focusable)
 *                        and the number keys 1..0 (with the hotkey's modifiers) are registered;
 *   hold it           -> a pad is played by a click or its number key;
 *   let one key go    -> a short poll of the key states sees it and hides the window; the number keys
 *                        are given back.
 *
 * Everything that touches the system is injected (window, key states, front window, shortcuts):
 * tests use fakes. In safe mode no hotkey is registered; the page's preview still works.
 */
import { normalizeAccelerator, prettyAccelerator, reservedReason, type AppHotkey } from '../../shared/sound-hotkeys'
import {
  createDefaultSboFile,
  digitAccelerators,
  gridSize,
  holdKeys,
  mainKey,
  overlayPads,
  placeGrid,
  SBO_FILE_VERSION,
  SBO_POLL_MS,
  SBO_PREVIEW_MS,
  sboFileSchema,
  type Rect,
  type SboDiagnostics,
  type SboFile,
  type SboHideReason,
  type SboPad,
  type SboPatch,
  type SboSnapshot,
  type SboView
} from '../../shared/sboverlay'
import type { SoundColor } from '../../shared/sounds'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const SBO_SPEC: VersionedFileSpec<SboFile> = {
  label: 'sboverlay.json',
  version: SBO_FILE_VERSION,
  schema: sboFileSchema,
  migrations: {},
  createDefault: createDefaultSboFile
}

export interface SboRegistrar {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

/** The overlay window. show() must not take the focus. */
export interface SboWindowPort {
  show(bounds: Rect, opacity: number, view: SboView): void
  update(view: SboView): void
  hide(): void
  /** Make the window ahead of the first press (the hotkey was registered). */
  warm(): void
}

export interface SboSounds {
  sounds: { id: string; name: string; color: SoundColor; favourite: boolean }[]
  missing: string[]
  playing: string[]
}

export interface SboTimers {
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface SboDeps {
  filePath: string
  safeMode: boolean
  /** A reason no hotkey is registered (safe mode), or null. */
  hotkeysOff: string | null
  registrar: SboRegistrar
  /** Keys the rest of the app owns, named for a sentence. */
  others: () => AppHotkey[]
  sounds: () => SboSounds
  play: (soundId: string) => Promise<{ warnings: string[] }>
  window: SboWindowPort
  /** The bounds (DIP) of the display the game is on. */
  displayArea: () => Rect
  /** Is this virtual key down now? */
  keyDown: (vk: number) => boolean
  /** The process id of the window in front, or null when there is none. */
  foreground: () => number | null
  push: (snapshot: SboSnapshot) => void
  reportError: (message: string) => void
  timers?: SboTimers
  now?: () => Date
}

const realTimers: SboTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
}

function emptyDiag(): SboDiagnostics {
  return {
    presses: 0,
    lastShownAt: null,
    lastHiddenAt: null,
    lastHideReason: null,
    shownMs: null,
    foregroundBefore: null,
    foregroundWhileShown: null,
    focusKept: null,
    bounds: null,
    digitsRegistered: [],
    digitProblems: [],
    holdKeys: [],
    pollMs: SBO_POLL_MS,
    focusable: false,
    lastPick: null,
    lastError: null
  }
}

export class SbOverlayService {
  private readonly store: VersionedStore<SboFile>
  private readonly timers: SboTimers
  private registeredKey: string | null = null
  private hotkeyProblem: string | null = null
  private digits: string[] = []
  private shown: { mode: 'hold' | 'preview'; at: number; pads: SboPad[]; columns: number; picked: SboView['picked'] } | null = null
  private poll: unknown = null
  private previewTimer: unknown = null
  private diag: SboDiagnostics = emptyDiag()

  constructor(private readonly d: SboDeps) {
    this.store = VersionedStore.open(d.filePath, SBO_SPEC)
    this.timers = d.timers ?? realTimers
  }

  private now(): Date {
    return this.d.now ? this.d.now() : new Date()
  }

  // ---- state -------------------------------------------------------------------------------------

  private pads(): SboPad[] {
    const s = this.d.sounds()
    return overlayPads(s.sounds, s.missing, this.store.get())
  }

  snapshot(): SboSnapshot {
    const file = this.store.get()
    return {
      file,
      hotkeyProblem: this.hotkeyProblem,
      hotkeyActive: this.registeredKey !== null,
      visible: this.shown !== null,
      pads: this.pads(),
      safeMode: this.d.safeMode,
      loadError: this.store.loadError,
      diag: structuredClone(this.diag)
    }
  }

  private push(): SboSnapshot {
    const s = this.snapshot()
    this.d.push(s)
    return s
  }

  /** The keys this feature holds, for the other features' conflict checks. Only while it is on. */
  ownHotkeysNamed(): AppHotkey[] {
    const f = this.store.get()
    return f.enabled && f.hotkey !== null ? [{ name: t('sboverlay.hotkeyName'), accelerator: f.hotkey }] : []
  }

  /** corekeys: the pads' number keys the hold key takes while it is held (as the hotkey list counts them). Only while it is on. */
  digitKeysNamed(): AppHotkey[] {
    const f = this.store.get()
    if (!f.enabled || f.hotkey === null) return []
    return digitAccelerators(f.hotkey, this.pads().length).map((d) => ({ name: t('sboverlay.digitName'), accelerator: d.accelerator }))
  }

  // ---- settings ------------------------------------------------------------------------------------

  set(patch: SboPatch): SboSnapshot {
    const before = this.store.get()
    const next = this.store.update((f) => ({ ...f, ...patch }))
    if (before.enabled !== next.enabled) {
      if (!next.enabled && this.shown) this.hide('turned-off')
      this.applyHotkey()
    } else if (this.shown) this.refreshView()
    return this.push()
  }

  /** Why `accel` cannot be the overlay hotkey, or null. */
  private keyProblem(accel: string): string | null {
    const reserved = reservedReason(accel, t)
    if (reserved) return reserved
    const key = prettyAccelerator(accel)
    if (/^[0-9]$/.test(mainKey(accel))) return t('sboverlay.err.digitHotkey', { key })
    try {
      holdKeys(accel)
    } catch {
      return t('sboverlay.err.cannotWatch', { key })
    }
    const n = normalizeAccelerator(accel)
    const hit = this.d.others().find((o) => normalizeAccelerator(o.accelerator) === n)
    return hit ? t('sboverlay.err.keyUsedBy', { key, name: hit.name }) : null
  }

  /** Set or clear the hotkey. Raises with the reason when the key is reserved, used or cannot be watched. */
  setHotkey(accelerator: string | null): SboSnapshot {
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
    // Whatever cleared the shortcuts also took the number keys of a shown overlay.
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
    }    else this.hotkeyProblem = t('sboverlay.err.taken', { key: prettyAccelerator(f.hotkey) })
    this.push()
  }

  resetBroken(): SboSnapshot {
    this.store.resetBroken()
    this.applyHotkey()
    return this.push()
  }

  // ---- showing and hiding ------------------------------------------------------------------------

  /** The hotkey went down (Windows repeats it while it is held: a repeat changes nothing). */
  press(): void {
    if (this.shown?.mode === 'hold') return
    this.diag.presses++
    if (this.shown) this.hide('hotkey-changed')
    try {
      this.show('hold')
    } catch (err) {
      this.d.reportError(t('sboverlay.err.show', { error: (err as Error).message }))
    }
  }

  /** The page's "Show a preview": shown for a few seconds, no number keys, no hotkey needed. */
  preview(): SboSnapshot {
    if (this.shown) this.hide('preview-ended')
    this.show('preview')
    return this.push()
  }

  private view(): SboView {
    const s = this.shown
    const f = this.store.get()
    return {
      pads: s?.pads ?? [],
      size: f.size,
      columns: s?.columns ?? 1,
      playing: this.d.sounds().playing,
      picked: s?.picked ?? null,
      preview: s?.mode === 'preview',
      hotkey: f.hotkey
    }
  }

  private show(mode: 'hold' | 'preview'): void {
    const f = this.store.get()
    const pads = this.pads()
    const grid = gridSize(pads.length, f.size)
    const bounds = placeGrid(f.position, this.d.displayArea(), grid.width, grid.height)
    const before = this.readForeground()
    const keys = mode === 'hold' && f.hotkey !== null ? holdKeys(f.hotkey) : []
    this.shown = { mode, at: this.now().getTime(), pads, columns: grid.columns, picked: null }
    this.diag = {
      ...this.diag,
      lastShownAt: this.now().toISOString(),
      foregroundBefore: before,
      foregroundWhileShown: null,
      focusKept: null,
      bounds,
      digitsRegistered: [],
      digitProblems: [],
      holdKeys: keys
    }
    this.d.window.show(bounds, f.opacity, this.view())
    if (mode === 'hold' && f.hotkey !== null) {
      this.registerDigits(f.hotkey, pads)
      let first = true
      this.poll = this.timers.setInterval(() => {
        if (first) {
          first = false
          this.checkFocus()
        }
        this.checkRelease(keys)
      }, SBO_POLL_MS)
    } else {
      this.previewTimer = this.timers.setTimeout(() => {
        this.previewTimer = null
        this.hide('preview-ended')
      }, SBO_PREVIEW_MS)
      this.checkFocus()
    }
    this.push()
  }

  private readForeground(): number | null {
    try {
      return this.d.foreground()
    } catch (err) {
      this.diag.lastError = t('sboverlay.err.foreground', { error: (err as Error).message })
      return null
    }
  }

  private checkFocus(): void {
    const now = this.readForeground()
    this.diag.foregroundWhileShown = now
    this.diag.focusKept = this.diag.foregroundBefore === null || now === null ? null : this.diag.foregroundBefore === now
    this.push()
  }

  private checkRelease(keys: number[]): void {
    let allDown: boolean
    try {
      allDown = keys.every((vk) => this.d.keyDown(vk))
    } catch (err) {
      const message = t('sboverlay.err.keyState', { error: (err as Error).message })
      this.diag.lastError = message
      this.hide('released')
      this.d.reportError(message)
      return
    }
    if (!allDown) this.hide('released')
  }

  private registerDigits(hotkey: string, pads: SboPad[]): void {
    const others = this.d.others()
    for (const { key, accelerator } of digitAccelerators(hotkey, pads.length)) {
      const n = normalizeAccelerator(accelerator)
      const hit = others.find((o) => normalizeAccelerator(o.accelerator) === n)
      if (hit) {
        this.diag.digitProblems.push({ key, reason: t('sboverlay.digit.usedBy', { key: prettyAccelerator(accelerator), name: hit.name }) })
        continue
      }
      const pad = pads.find((p) => p.key === key)
      if (!pad) continue
      if (this.d.registrar.register(accelerator, () => this.pickByKey(pad.soundId))) {
        this.digits.push(accelerator)
        this.diag.digitsRegistered.push(key)
      } else this.diag.digitProblems.push({ key, reason: t('sboverlay.digit.taken', { key: prettyAccelerator(accelerator) }) })
    }
  }

  private hide(reason: SboHideReason): void {
    if (this.poll !== null) this.timers.clearInterval(this.poll)
    if (this.previewTimer !== null) this.timers.clearTimeout(this.previewTimer)
    this.poll = null
    this.previewTimer = null
    for (const a of this.digits) this.d.registrar.unregister(a)
    this.digits = []
    const at = this.shown?.at ?? null
    this.shown = null
    this.d.window.hide()
    const now = this.now()
    this.diag.lastHiddenAt = now.toISOString()
    this.diag.lastHideReason = reason
    this.diag.shownMs = at === null ? null : now.getTime() - at
    this.push()
  }

  private refreshView(): void {
    if (!this.shown) return
    this.d.window.update(this.view())
  }

  /** The app's theme, font or style changed: redraw a shown overlay in it (the window reads the settings on every view). */
  lookChanged(): void {
    this.refreshView()
  }

  /** The sounds changed (something started or stopped playing): redraw a shown overlay. */
  soundsChanged(): void {
    this.refreshView()
  }

  // ---- picking -----------------------------------------------------------------------------------

  private pickByKey(soundId: string): void {
    this.pick(soundId, 'key').catch((err: unknown) => this.d.reportError((err as Error).message))
  }

  /** A click in the overlay window (validated id) or a number key. Errors are shown in the overlay and reported. */
  async pick(soundId: string, via: 'mouse' | 'key'): Promise<void> {
    const pad = this.shown?.pads.find((p) => p.soundId === soundId)
    if (!this.shown || !pad) throw new Error(t('sboverlay.err.notOnOverlay'))
    let error: string | null = null
    try {
      const r = await this.d.play(soundId)
      if (r.warnings.length > 0) error = r.warnings.join('; ')
    } catch (err) {
      error = (err as Error).message
    }
    if (error !== null) this.d.reportError(t('sboverlay.err.play', { name: pad.name, error }))
    this.diag.lastPick = { soundId, name: pad.name, via, at: this.now().toISOString(), error }
    if (this.shown) {
      this.shown.picked = { soundId, error }
      this.refreshView()
    }
    this.push()
  }

  shutdown(): void {
    if (this.shown) this.hide('shutdown')
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
  }
}
