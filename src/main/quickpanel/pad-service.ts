/**
 * The quick panel with a game controller, behind the IPC channels quickpanel:pad*. Owns quickpanel-pad.json
 * and the polling loop.
 *
 *   off (the default), or the quick panel off  -> nothing is read, no timer runs;
 *   on, no controller found                     -> the four XInput slots are read 4 times a second;
 *   on, a controller connected                  -> its slot is read about 60 times a second (the empty
 *                                                  slots once a second, for a second controller).
 *
 * Each read goes through PadInput (src/shared/qp-pad.ts): the chord held half a second opens or closes the
 * panel (QuickPanelService.press, as the hotkey does); while the panel is open the d-pad / left stick, A and
 * B become the panel's arrow keys, Enter and Esc (QuickPanelService.key). The renderer's Gamepad API is not
 * used: it only reads while a Vizor window has the focus, and the panel never takes it.
 *
 * A failing read (XInput missing or answering an error) stops the polling, is shown on the card and reported
 * once; changing a setting tries again. Everything that touches the system is injected: tests and safe mode
 * use a fake controller.
 */
import {
  chordBits,
  createDefaultQpPadFile,
  buttonNames,
  mergePads,
  PadInput,
  padPollMs,
  QP_PAD_FILE_VERSION,
  QP_PAD_RESCAN_MS,
  QP_PAD_SLOTS,
  qpPadFileSchema,
  type PadEvent,
  type PadRaw,
  type QpPadFile,
  type QpPadPatch,
  type QpPadSnapshot
} from '../../shared/qp-pad'
import type { QpNavKey } from '../../shared/quickpanel'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const QP_PAD_SPEC: VersionedFileSpec<QpPadFile> = {
  label: 'quickpanel-pad.json',
  version: QP_PAD_FILE_VERSION,
  schema: qpPadFileSchema,
  migrations: {},
  createDefault: createDefaultQpPadFile
}

/** One controller slot: its state, null when nothing is connected there. Raises when it cannot be read. */
export interface PadSource {
  readonly kind: 'xinput' | 'fake'
  read(user: number): PadRaw | null
}

/** The safe-mode and test controller: four slots set by hand. */
export class FakePadSource implements PadSource {
  readonly kind = 'fake' as const
  readonly slots: (PadRaw | null)[] = [null, null, null, null]
  /** Reads per slot, to check how often it is read. */
  readonly reads = [0, 0, 0, 0]
  failWith: string | null = null

  read(user: number): PadRaw | null {
    this.reads[user] = (this.reads[user] ?? 0) + 1
    if (this.failWith !== null) throw new Error(this.failWith)
    const s = this.slots[user]
    return s ? { ...s } : null
  }
}

export function idlePad(buttons = 0): PadRaw {
  return { packet: 1, buttons, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 }
}

/** What the controller drives: the quick panel service. */
export interface QpPadPanel {
  /** The quick panel is switched on (and its file readable). */
  isEnabled(): boolean
  isOpen(): boolean
  /** As the hotkey: open, or close when open. */
  press(): void
  key(k: QpNavKey): void
}

export interface QpPadTimers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface QpPadDeps {
  filePath: string
  safeMode: boolean
  source: PadSource
  panel: QpPadPanel
  push: (s: QpPadSnapshot) => void
  reportError: (message: string) => void
  timers?: QpPadTimers
  /** ms clock. */
  now?: () => number
}

const realTimers: QpPadTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
}

export class QpPadService {
  private readonly store: VersionedStore<QpPadFile>
  private readonly timers: QpPadTimers
  private readonly input: PadInput
  private timer: unknown = null
  private pollMs: number | null = null
  private connected: number[] = []
  private lastScan = -Infinity
  private error: string | null = null
  private raw: PadRaw | null = null
  private lastEvent: QpPadSnapshot['lastEvent'] = null
  private reads = 0
  /** Inside a read: what it fires (the panel opening) calls sync() back; the read itself decides what comes next. */
  private inTick = false
  /** What the page last got, to push only changes (not 60 times a second). */
  private pushedKey = ''

  constructor(private readonly d: QpPadDeps) {
    this.store = VersionedStore.open(d.filePath, QP_PAD_SPEC)
    this.timers = d.timers ?? realTimers
    this.input = new PadInput(chordBits(this.store.get().chord))
  }

  private now(): number {
    return this.d.now ? this.d.now() : Date.now()
  }

  snapshot(): QpPadSnapshot {
    const file = this.store.get()
    return {
      file,
      loadError: this.store.loadError,
      safeMode: this.d.safeMode,
      source: this.d.source.kind,
      panelOff: !this.d.panel.isEnabled(),
      polling: this.pollMs === null ? 'off' : this.connected.length > 0 ? 'fast' : 'slow',
      pollMs: this.pollMs,
      connected: [...this.connected],
      error: this.error,
      raw: this.raw ? { ...this.raw, names: buttonNames(this.raw.buttons) } : null,
      lastEvent: this.lastEvent,
      reads: this.reads
    }
  }

  private push(): QpPadSnapshot {
    const s = this.snapshot()
    this.pushedKey = this.changeKey(s)
    this.d.push(s)
    return s
  }

  /** Push when something the page shows changed (the stick's exact numbers are not one of them). */
  private pushIfChanged(): void {
    const s = this.snapshot()
    const key = this.changeKey(s)
    if (key === this.pushedKey) return
    this.pushedKey = key
    this.d.push(s)
  }

  private changeKey(s: QpPadSnapshot): string {
    return JSON.stringify([s.file, s.loadError, s.panelOff, s.polling, s.connected, s.error, s.raw?.buttons ?? null, s.lastEvent])
  }

  set(patch: QpPadPatch): QpPadSnapshot {
    const next = this.store.update((f) => ({ ...f, ...patch }))
    this.input.setChord(chordBits(next.chord))
    this.error = null // a setting changed: try reading again
    this.sync()
    return this.push()
  }

  resetBroken(): QpPadSnapshot {
    this.store.resetBroken()
    this.input.setChord(chordBits(this.store.get().chord))
    this.sync()
    return this.push()
  }

  /** Should the controller be read at all. */
  private wanted(): boolean {
    return this.store.get().enabled && this.store.loadError === null && this.error === null && this.d.panel.isEnabled()
  }

  /** Start or stop reading to match the settings. Call after the quick panel is switched on or off. */
  sync(): void {
    if (this.inTick) return
    if (this.wanted()) {
      if (this.timer === null) this.schedule(0)
    } else if (this.timer !== null || this.pollMs !== null) this.stop()
    this.pushIfChanged()
  }

  private schedule(ms: number): void {
    this.timer = this.timers.setTimeout(() => this.tick(), ms)
  }

  private stop(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer)
    this.timer = null
    this.pollMs = null
    this.connected = []
    this.lastScan = -Infinity
    this.raw = null
    this.input.step(null, this.now(), false)
  }

  private tick(): void {
    this.timer = null
    if (!this.wanted()) {
      this.stop()
      this.pushIfChanged()
      return
    }
    const now = this.now()
    let merged: PadRaw | null = null
    try {
      const scanAll = this.connected.length === 0 || now - this.lastScan >= QP_PAD_RESCAN_MS
      const found: number[] = []
      for (const slot of scanAll ? QP_PAD_SLOTS : this.connected) {
        const r = this.d.source.read(slot)
        if (r) {
          found.push(slot)
          merged = mergePads(merged, r)
        }
      }
      if (scanAll) this.lastScan = now
      this.connected = found
    } catch (err) {
      this.error = t('quickpanel.pad.err.read', { error: (err as Error).message })
      this.d.reportError(this.error)
      this.stop()
      this.pushIfChanged()
      return
    }
    this.reads++
    this.raw = merged
    this.inTick = true
    try {
      for (const ev of this.input.step(merged, now, this.d.panel.isOpen())) this.fire(ev, now)
    } catch (err) {
      this.error = t('quickpanel.pad.err.panel', { error: (err as Error).message })
      this.d.reportError(this.error)
    } finally {
      this.inTick = false
    }
    this.pollMs = padPollMs(true, this.connected.length > 0)
    this.pushIfChanged()
    // The panel may have been switched off by what fired.
    if (this.wanted() && this.pollMs !== null) this.schedule(this.pollMs)
    else {
      this.stop()
      this.pushIfChanged()
    }
  }

  private fire(ev: PadEvent, now: number): void {
    this.lastEvent = { event: ev, at: new Date(now).toISOString() }
    if (ev === 'toggle') this.d.panel.press()
    else this.d.panel.key(ev)
  }

  shutdown(): void {
    this.stop()
  }
}
