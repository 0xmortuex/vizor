/**
 * The Electron side of the quick panel window: created once (hidden), placed and shown without taking the
 * focus, hidden again (the soundboard overlay's approach). A tile click and the close button arrive on their
 * own channels and are accepted only from this window, with a valid tile id.
 */
import { ipcMain, type BrowserWindow } from 'electron'
import { overlayCardLook, overlayLookOf } from '../../shared/overlay-look'
import { qpTileIdSchema, type QpTileId, type QpView, type QpWindowPayload } from '../../shared/quickpanel'
import { QP_VIEW_EVENT, QP_WINDOW_ACTIVATE, QP_WINDOW_CLOSE } from '../../shared/quickpanel-channels'
import type { Rect } from '../../shared/sboverlay'
import type { Settings } from '../../shared/schemas'
import type { Language } from '../../shared/i18n'
import { createQuickPanelWindow, type RendererLocation } from '../windows'
import type { QpWindowPort } from './service'

export interface QpWindowOptions {
  preload: string
  loc: RendererLocation
  language: () => Language
  settings: () => Settings
  onActivate: (tileId: QpTileId) => void
  onClose: () => void
}

export class QpWindow implements QpWindowPort {
  private win: BrowserWindow | null = null
  private loaded = false
  private pending: QpWindowPayload | null = null

  constructor(private readonly o: QpWindowOptions) {
    ipcMain.on(QP_WINDOW_ACTIVATE, (e, raw: unknown) => {
      // Only the panel window may run a tile; anything else is not ours.
      if (!this.mine(e.sender)) return
      this.o.onActivate(qpTileIdSchema.parse(raw))
    })
    ipcMain.on(QP_WINDOW_CLOSE, (e) => {
      if (!this.mine(e.sender)) return
      this.o.onClose()
    })
  }

  private mine(sender: Electron.WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && sender === this.win.webContents
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    this.loaded = false
    const win = createQuickPanelWindow({ preload: this.o.preload, loc: this.o.loc })
    win.webContents.on('did-finish-load', () => {
      this.loaded = true
      win.webContents.send('i18n:language', this.o.language())
      if (this.pending) win.webContents.send(QP_VIEW_EVENT, this.pending)
    })
    this.win = win
    return win
  }

  warm(): void {
    this.ensure()
  }

  private send(view: QpView): void {
    // The look (overlay-look.ts) is read on every view, so a theme change shows at the next redraw.
    const s = this.o.settings()
    const payload: QpWindowPayload = { view, look: overlayCardLook(overlayLookOf(s), s.overlay.colors ?? 'theme') }
    this.pending = payload
    if (this.loaded && this.win && !this.win.isDestroyed()) this.win.webContents.send(QP_VIEW_EVENT, payload)
  }

  show(bounds: Rect, view: QpView): void {
    const win = this.ensure()
    this.send(view)
    win.setBounds(bounds)
    win.setAlwaysOnTop(true, 'screen-saver')
    win.showInactive()
    win.moveTop()
  }

  update(view: QpView): void {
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
