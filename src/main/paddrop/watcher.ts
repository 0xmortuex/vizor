/**
 * paddrop: notes controllers that drop out and come back while a game runs (the rule is in shared/paddrop.ts).
 * The app ticks it every second; without a running game nothing is read. Each game's drops are handed to its
 * session record when the session ends (SessionsService.padDropsFor).
 *
 * The real reader is XInput, so only Xbox-compatible controllers are seen: a PlayStation or other controller
 * counts only when something (Steam, DS4Windows) presents it as an Xbox one.
 */
import { t } from '../i18n'
import { MAX_PAD_DROPS, PadDropTracker, type PadDrop, type PadDropNote } from '../../shared/paddrop'

export const PADDROP_INTERVAL_MS = 1000
/** A run whose game vanished but whose session never took it is dropped after this long. */
const ORPHAN_MS = 60_000

export interface PadDropWatcherDeps {
  now: () => number
  running: () => { gameId: string }[]
  /** Whether a controller is in this slot (0-3). Raises when Windows does not tell. */
  connected: (slot: number) => boolean
  /** A read that failed (said once per game run; that run is not read again). */
  report: (message: string) => void
}

export class PadDropWatcher {
  private readonly runs = new Map<string, { since: number; seenAt: number; failed: boolean; drops: PadDrop[] }>()
  private tracker = new PadDropTracker()

  constructor(private readonly d: PadDropWatcherDeps) {}

  tick(): void {
    const now = this.d.now()
    for (const g of this.d.running()) {
      const run = this.runs.get(g.gameId)
      if (run) run.seenAt = now
      else this.runs.set(g.gameId, { since: now, seenAt: now, failed: false, drops: [] })
    }
    for (const [id, run] of this.runs) if (now - run.seenAt > ORPHAN_MS) this.runs.delete(id)
    const reading = [...this.runs.values()].filter((r) => r.seenAt === now && !r.failed)
    if (reading.length === 0) {
      this.tracker = new PadDropTracker()
      return
    }
    try {
      for (const drop of this.tracker.tick(now, this.d.connected)) {
        // A drop from before a second game started is not that game's.
        for (const run of reading) if (drop.at >= run.since && run.drops.length < MAX_PAD_DROPS) run.drops.push(drop)
      }
    } catch (err) {
      for (const run of reading) run.failed = true
      this.d.report(t('sessions.paddrop.err.read', { detail: err instanceof Error ? err.message : String(err) }))
    }
  }

  /** The note of a game's run (null when no controller dropped out). The run is forgotten. */
  noteFor(gameId: string): PadDropNote | null {
    const run = this.runs.get(gameId)
    this.runs.delete(gameId)
    return run && run.drops.length > 0 ? { drops: run.drops } : null
  }
}
