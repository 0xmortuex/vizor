/**
 * What OBS did during each running game's session, for its recap: the clips saved (ReplayBufferSaved)
 * and the rise of OBS's skipped-frame counters (GetStats). Like the recap's ping tracker, it only
 * collects; the recap service takes the result when the session ends.
 */
import { FrameCounter, OBS_MAX_CLIPS, type ObsStats, type RecapObs } from '../../shared/obs'

interface Running {
  clips: string[]
  clipCount: number
  frames: FrameCounter
  /** OBS was connected at some point during the session. */
  seen: boolean
}

export class ObsSessionTracker {
  private readonly games = new Map<string, Running>()
  private readonly clipListeners: ((path: string) => void)[] = [] // cs2clips

  /** cs2clips: called with every clip OBS saved (the CS2 kill clips learn their file this way). */
  onClip(fn: (path: string) => void): void {
    this.clipListeners.push(fn)
  }

  /** A game's session started. */
  start(gameId: string, connected: boolean): void {
    this.games.set(gameId, { clips: [], clipCount: 0, frames: new FrameCounter(), seen: connected })
  }

  /** Any game is running (the stats are polled while one is). */
  get active(): boolean {
    return this.games.size > 0
  }

  /** OBS connected while games run. */
  connected(): void {
    for (const g of this.games.values()) g.seen = true
  }

  /** A clip was saved: it belongs to every game running now. */
  clip(path: string): void {
    for (const fn of this.clipListeners) fn(path) // cs2clips
    for (const g of this.games.values()) {
      g.clipCount++
      g.clips = [...g.clips, path].slice(-OBS_MAX_CLIPS)
    }
  }

  stats(s: ObsStats): void {
    for (const g of this.games.values()) g.frames.add(s)
  }

  /** The connection was lost: the next sample starts a new run of the counters (no rise across the gap). */
  disconnected(): void {
    for (const g of this.games.values()) {
      const next = new FrameCounter()
      next.outputTotal = g.frames.outputTotal
      next.outputSkipped = g.frames.outputSkipped
      next.renderTotal = g.frames.renderTotal
      next.renderSkipped = g.frames.renderSkipped
      g.frames = next
    }
  }

  /** The session ended: its OBS part, or null when OBS was never connected and no clip was saved. */
  take(gameId: string): RecapObs | null {
    const g = this.games.get(gameId)
    this.games.delete(gameId)
    if (!g || (!g.seen && g.clipCount === 0)) return null
    const f = g.frames
    return { clips: g.clips, clipCount: g.clipCount, outputTotal: f.outputTotal, outputSkipped: f.outputSkipped, renderTotal: f.renderTotal, renderSkipped: f.renderSkipped }
  }
}
