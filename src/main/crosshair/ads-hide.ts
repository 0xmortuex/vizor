/**
 * adshide: "Hide while aiming". While the chosen mouse button is held (or after a click, in toggle mode)
 * the crosshair overlay is made invisible, so it does not sit on top of a scope.
 *
 * Rules
 *  - Read only. The button is polled (GetAsyncKeyState in the real source); no mouse hook is installed and
 *    no input is blocked or changed.
 *  - Polling runs only while the crosshair is on screen AND the option is on. It stops the moment either
 *    is no longer true, and the crosshair is shown again if it was hidden.
 *  - Hiding is a cheap switch the owner supplies (window opacity); the window is never recreated.
 *  - A failed read is reported with a sentence, polling stops and the crosshair is shown. It does not
 *    start again until the crosshair is shown anew or the option changes.
 */
import { DEFAULT_ADS_HIDE, type AdsButton, type AdsHideSettings } from '../../shared/crosshair-schema'
import { t } from '../i18n'
import type { Scheduler } from '../processes/watcher'

/** Windows virtual-key codes of the buttons (VK_RBUTTON, VK_MBUTTON, VK_XBUTTON1, VK_XBUTTON2). */
export const ADS_VK: Record<AdsButton, number> = { right: 0x02, middle: 0x04, x1: 0x05, x2: 0x06 }

/** About 120 reads a second. */
export const ADS_POLL_MS = 8

export interface AdsButtonSource {
  /** Is the button held right now? Throws when it cannot be read. */
  isDown(button: AdsButton): boolean
}

/** Safe mode and tests: no real input is read. Every button is up unless a test presses it. */
export class FakeAdsButtonSource implements AdsButtonSource {
  private readonly held = new Set<AdsButton>()
  failWith: Error | null = null
  reads = 0
  press(b: AdsButton): void {
    this.held.add(b)
  }
  release(b: AdsButton): void {
    this.held.delete(b)
  }
  isDown(b: AdsButton): boolean {
    this.reads += 1
    if (this.failWith) throw this.failWith
    return this.held.has(b)
  }
}

// ---- the state machine (pure) --------------------------------------------------------------------

export interface AdsState {
  hidden: boolean
  /** The button's state at the last read. Starts as "down" so a button already held when watching starts is not a toggle click. */
  wasDown: boolean
  /** When the press that will hide the crosshair happened (waiting for the delay), else null. */
  pendingSince: number | null
}

export const ADS_START: AdsState = { hidden: false, wasDown: true, pendingSince: null }

/** One read of the button. Returns the next state; `hidden` is whether the crosshair should be invisible now. */
export function adsStep(s: AdsState, down: boolean, now: number, cfg: Pick<AdsHideSettings, 'mode' | 'delayMs'>): AdsState {
  let { hidden, pendingSince } = s
  if (cfg.mode === 'hold') {
    if (!down) return { hidden: false, wasDown: false, pendingSince: null }
    if (!hidden && pendingSince === null) pendingSince = now
  } else if (down && !s.wasDown) {
    // toggle: a new click shows a hidden crosshair, cancels a waiting hide, or starts one
    if (hidden) hidden = false
    else if (pendingSince !== null) pendingSince = null
    else pendingSince = now
  }
  if (pendingSince !== null && now - pendingSince >= cfg.delayMs) {
    hidden = true
    pendingSince = null
  }
  return { hidden, wasDown: down, pendingSince }
}

// ---- the poller ---------------------------------------------------------------------------------

export interface AdsHideDeps {
  source: AdsButtonSource
  scheduler: Scheduler
  now: () => number
  /** Make the crosshair invisible (true) or visible again (false). Must be instant and cheap. */
  setHidden: (hidden: boolean) => void
  reportError: (message: string) => void
  intervalMs?: number
}

export class AdsHideWatcher {
  private timer: unknown = null
  private state: AdsState = ADS_START
  private cfg: AdsHideSettings = DEFAULT_ADS_HIDE
  /** The settings the running poll was started with (a change restarts it). */
  private key: string | null = null
  /** Set after a failed read: no restart until the crosshair is shown anew or the settings change. */
  private failedKey: string | null = null

  constructor(private readonly d: AdsHideDeps) {}

  get polling(): boolean {
    return this.timer !== null
  }

  get hidden(): boolean {
    return this.state.hidden
  }

  /** Call whenever the crosshair shows or hides, or the settings change. */
  sync(settings: AdsHideSettings | undefined, crosshairVisible: boolean): void {
    const cfg = settings ?? DEFAULT_ADS_HIDE
    const active = crosshairVisible && cfg.enabled
    if (!crosshairVisible) this.failedKey = null
    if (!active) {
      this.stop()
      return
    }
    const key = JSON.stringify(cfg)
    if (this.failedKey === key) return
    this.failedKey = null
    if (this.timer !== null && this.key === key) return
    this.stop()
    this.cfg = cfg
    this.key = key
    this.state = ADS_START
    this.timer = this.d.scheduler.setInterval(() => this.tick(), this.d.intervalMs ?? ADS_POLL_MS)
  }

  /** Stop polling and show the crosshair again if it was hidden. */
  stop(): void {
    if (this.timer !== null) this.d.scheduler.clearInterval(this.timer)
    this.timer = null
    this.key = null
    const wasHidden = this.state.hidden
    this.state = ADS_START
    if (wasHidden) this.d.setHidden(false)
  }

  private tick(): void {
    if (this.timer === null) return
    let down: boolean
    try {
      down = this.d.source.isDown(this.cfg.button)
    } catch (err) {
      const key = this.key
      this.stop()
      this.failedKey = key
      this.d.reportError(t('adshide.err.read', { error: (err as Error).message }))
      return
    }
    const next = adsStep(this.state, down, this.d.now(), this.cfg)
    const changed = next.hidden !== this.state.hidden
    this.state = next
    if (changed) this.d.setHidden(next.hidden)
  }
}
