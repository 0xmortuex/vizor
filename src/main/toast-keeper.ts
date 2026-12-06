/**
 * Shows Windows notifications whose click works. An Electron `Notification` that nothing refers to any
 * more is garbage-collected after `show()`, and with it the click handler: the toast stays on screen
 * (and in the Windows notification centre) but a click on it does nothing. The keeper holds every shown
 * notification until it is clicked or fails, keeping the newest `limit` ones.
 */
export interface ToastLike {
  on(event: 'click', listener: () => void): unknown
  on(event: 'failed', listener: (event: unknown, error: string) => void): unknown
  show(): void
}

export interface ToastKeeperDeps {
  make(title: string, body: string): ToastLike
  /** A failed toast: logged by the caller, not shown again (a notice about a notice would loop). */
  failed(title: string, error: string): void
  limit?: number
}

export class ToastKeeper {
  private readonly kept: ToastLike[] = []

  constructor(private readonly d: ToastKeeperDeps) {}

  /** How many notifications are held (for tests). */
  get size(): number {
    return this.kept.length
  }

  show(title: string, body: string, onClick: () => void): void {
    const n = this.d.make(title, body)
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
    n.on('failed', (_event, error) => {
      release()
      this.d.failed(title, error)
    })
    n.show()
  }
}
