/**
 * Shows Windows notifications whose click works. An Electron `Notification` that nothing refers to any
 * more is garbage-collected after `show()`, and with it the click handler: the toast stays on screen
 * (and in the Windows notification centre) but a click on it does nothing. The keeper holds every shown
 * notification until it is clicked or fails, keeping the newest `limit` ones.
 *
 * notifprefs: it is also the one place that decides whether a kind of notification is shown at all
 * (`allowed`, the per-kind switches in Settings). The callers record every notification in the in-app
 * notification centre before calling `show`, so one that is turned off here is not lost.
 */
import type { NoticeAbout } from '../shared/notice-targets' // notifprefs

export interface ToastLike {
  on(event: 'click', listener: () => void): unknown
  on(event: 'failed', listener: (event: unknown, error: string) => void): unknown
  /** startfail: one of the toast's buttons was pressed. */
  on(event: 'action', listener: (details: { actionIndex: number }) => void): unknown
  show(): void
}

/** startfail: a button on a toast. */
export interface ToastButton {
  text: string
  run: () => void
}

export interface ToastKeeperDeps {
  /** `buttons`: the toast's button labels (startfail), absent for none. */
  make(title: string, body: string, buttons?: readonly string[]): ToastLike
  /** A failed toast: logged by the caller, not shown again (a notice about a notice would loop). */
  failed(title: string, error: string): void
  /** notifprefs: whether this kind of notification is turned on (Settings > Notifications). */
  allowed(about: NoticeAbout): boolean
  /** dnd: whether "Quiet while I play" holds this toast (it is in the bell already). Absent: never. */
  hold?(about: NoticeAbout): boolean
  limit?: number
}

export class ToastKeeper {
  private readonly kept: ToastLike[] = []

  constructor(private readonly d: ToastKeeperDeps) {}

  /** How many notifications are held (for tests). */
  get size(): number {
    return this.kept.length
  }

  /**
   * Shows the notification if its kind is turned on (and it is not held while a game runs). Returns whether it was shown.
   * startfail: `buttons` are shown on the toast, each with what it does.
   */
  show(about: NoticeAbout, title: string, body: string, onClick: () => void, buttons: readonly ToastButton[] = []): boolean {
    if (!this.d.allowed(about)) return false
    if (this.d.hold?.(about)) return false // dnd
    this.display(title, body, onClick, buttons)
    return true
  }

  /** notifprefs: "Show an example" in Settings: shown even when its kind is turned off (the person asked for it). */
  showExample(title: string, body: string, onClick: () => void): void {
    this.display(title, body, onClick)
  }

  /** dnd: the "While you played" summary. Not a kind of its own: shown when Windows notifications are on at all. */
  showSummary(allOn: boolean, title: string, body: string, onClick: () => void): boolean {
    if (!allOn) return false
    this.display(title, body, onClick)
    return true
  }

  private display(title: string, body: string, onClick: () => void, buttons: readonly ToastButton[] = []): void {
    const n = buttons.length > 0 ? this.d.make(title, body, buttons.map((b) => b.text)) : this.d.make(title, body)
    this.kept.push(n)
    const limit = this.d.limit ?? 30
    while (this.kept.length > limit) this.kept.shift()
    const release = (): void => {
      const i = this.kept.indexOf(n)
      if (i >= 0) this.kept.splice(i, 1)
    }
    n.on('click', () => {
      release()
      onClick()
    })
    if (buttons.length > 0) {
      n.on('action', (details) => {
        release()
        buttons[details.actionIndex]?.run()
      })
    }
    n.on('failed', (_event, error) => {
      release()
      this.d.failed(title, error)
    })
    n.show()
  }
}
