/**
 * dnd: "Quiet while I play" (Settings > Notifications, `settings.quietPlay`, off by default).
 *
 * While a game runs, Vizor's own Windows notifications are held: not shown in Windows, but still recorded in
 * the bell (the callers record every notification before the toast keeper is asked). The safety kinds in
 * QUIET_PLAY_EXEMPT (src/shared/quiet-play.ts) are always shown, because they say what Vizor did or did not do around an anti-cheat or
 * the bypass while the person is in the game. When the last game closes, one summary toast tells how many
 * notifications were held; a click on it opens the bell.
 *
 * Nothing here changes Windows' own notification settings or Do Not Disturb. The held count lives in memory
 * only: after a crash there is nothing to put back, the held notifications are already in the bell.
 */
import type { NoticeAbout } from '../shared/notice-targets'
import { QUIET_PLAY_EXEMPT } from '../shared/quiet-play'

export { QUIET_PLAY_EXEMPT }

export interface QuietPlayDeps {
  /** The switch in Settings. */
  enabled(): boolean
  /** Whether any game runs now (the controller's running games). */
  playing(): boolean
  /** The last game closed and `count` notifications were held while it ran. */
  summary(count: number): void
}

export class QuietPlay {
  private held = 0
  private wasPlaying = false

  constructor(private readonly d: QuietPlayDeps) {}

  /** How many notifications are held since the games started (for tests and the summary). */
  get heldCount(): number {
    return this.held
  }

  /**
   * Whether this notification's Windows toast is held. A held one is counted for the summary. Asked only for
   * notifications whose kind is turned on (the per-kind switches decide first).
   */
  hold(about: NoticeAbout): boolean {
    if (QUIET_PLAY_EXEMPT.includes(about)) return false
    if (!this.d.enabled()) return false
    if (!this.d.playing()) return false
    this.held++
    this.wasPlaying = true // a game runs, so its end is seen even if no status change came in between
    return true
  }

  /**
   * Looks at whether a game runs (called on every status change). When the last game closed, the summary is
   * shown once for what was held, and the count starts again. Held notifications are summarised even when
   * the switch was turned off during the game: they were not shown.
   */
  check(): void {
    const playing = this.d.playing()
    if (this.wasPlaying && !playing && this.held > 0) {
      const count = this.held
      this.held = 0
      this.d.summary(count)
    }
    this.wasPlaying = playing
  }
}
