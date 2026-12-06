/**
 * The Electron side of the soundboard overlay window: created once (hidden), placed and shown without
 * taking the focus, hidden again. A click on a pad arrives on its own channel and is accepted only from
 * this window, with a valid sound id.
 */
import { ipcMain, screen, type BrowserWindow } from 'electron'
import { idSchema, type Settings } from '../../shared/schemas'
import type { Rect, SboView, SboWindowPayload } from '../../shared/sboverlay'
import { SBO_VIEW_EVENT, SBO_WINDOW_PICK } from '../../shared/sboverlay-channels'
import type { Language } from '../../shared/i18n'
import { createSbOverlayWindow, type RendererLocation } from '../windows'
import { readForegroundWindow } from '../native/win32'
import type { SboWindowPort } from './service'

export interface SboWindowOptions {
  preload: string
  loc: RendererLocation
  language: () => Language
  settings: () => Settings
  onPick: (soundId: string) => void
}

export class SboWindow implements SboWindowPort {
  private win: BrowserWindow | null = null
  private loaded = false
  private pending: SboWindowPayload | null = null

  constructor(private readonly o: SboWindowOptions) {
    ipcMain.on(SBO_WINDOW_PICK, (e, raw: unknown) => {
      // Only the overlay window may pick; anything else is not ours (as the sound player's channels do).
      if (!this.win || this.win.isDestroyed() || e.sender !== this.win.webContents) return
      this.o.onPick(idSchema.parse(raw))
    })
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    this.loaded = false
    const win = createSbOverlayWindow({ preload: this.o.preload, loc: this.o.loc })
    win.webContents.on('did-finish-load', () => {
      this.loaded = true
      win.webContents.send('i18n:language', this.o.language())
      if (this.pending) win.webContents.send(SBO_VIEW_EVENT, this.pending)
    })
    this.win = win
    return win
  }

  /** Create the window ahead of the first press, so the first show is not slowed by the page load. */
  warm(): void {
    this.ensure()
  }

  private send(view: SboView): void {
    const payload: SboWindowPayload = { view, settings: this.o.settings() }
    this.pending = payload
    if (this.loaded && this.win && !this.win.isDestroyed()) this.win.webContents.send(SBO_VIEW_EVENT, payload)
  }

  show(bounds: Rect, opacity: number, view: SboView): void {
    const win = this.ensure()
    this.send(view)
    win.setBounds(bounds)
    win.setOpacity(opacity)
    win.setAlwaysOnTop(true, 'screen-saver')
    win.showInactive()
    win.moveTop()
  }

  update(view: SboView): void {
    this.send(view)
  }

  hide(): void {
    if (this.win && !this.win.isDestroyed()) this.win.hide()
  }

  destroy(): void {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}

/** The bounds (DIP) of the display the window in front is on: the game's display. */
export function frontDisplayBounds(): Rect {
  const front = readForegroundWindow()
  if (front === null) return screen.getPrimaryDisplay().bounds
  const r = front.rect
  const dip = screen.screenToDipRect(null, { x: r.left, y: r.top, width: Math.max(1, r.right - r.left), height: Math.max(1, r.bottom - r.top) })
  return screen.getDisplayMatching(dip).bounds
}

export function frontProcessId(): number | null {
  return readForegroundWindow()?.pid ?? null
}
