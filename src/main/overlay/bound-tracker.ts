/**
 * bound: the CPU-/GPU-limited badge's live state, fed with the same frame batches as the FPS tracker
 * (fps.ts). Only the newest BOUND_WINDOW_MS of frame time is kept per swap chain; the shown state is
 * smoothed (src/shared/bound.ts). Pure: time is passed in.
 *
 * When PresentMon reports no GPU busy column the state is 'unsupported' and nothing is guessed; the
 * caller logs that once per capture (`takeUnsupportedNotice`).
 */
import type { FpsFrameStream } from '../helper/protocol'
import { BOUND_WINDOW_MS, BoundSmoother, boundWindow, lastWindow, type BoundFrame, type BoundLive } from '../../shared/bound'
import { STALE_AFTER_MS } from './fps'

interface Stored extends BoundFrame {
  at: number
}

export class BoundTracker {
  private streams = new Map<string, { pid: number; frames: Stored[] }>()
  private readonly smoother = new BoundSmoother()
  private smoothedKey: string | null = null
  private unsupported = false
  private noticeGiven = false

  /** Add a batch of frames that arrived at `now`. Raises when the busy times do not match the frames. */
  add(streams: readonly FpsFrameStream[], now: number): void {
    for (const s of streams) {
      if (s.frametimesMs.length === 0) continue
      if (s.gpuBusyMs === undefined) {
        this.unsupported = true
        continue
      }
      if (s.gpuBusyMs.length !== s.frametimesMs.length || (s.cpuBusyMs !== undefined && s.cpuBusyMs.length !== s.frametimesMs.length)) {
        throw new Error(`bound: ${s.frametimesMs.length} frames came with ${s.gpuBusyMs.length} GPU busy times`)
      }
      this.unsupported = false
      const key = `${s.pid}:${s.swapChain}`
      let entry = this.streams.get(key)
      if (!entry) {
        entry = { pid: s.pid, frames: [] }
        this.streams.set(key, entry)
      }
      const e = entry
      s.frametimesMs.forEach((ms, i) => e.frames.push({ at: now, ms, gpuBusyMs: s.gpuBusyMs?.[i] ?? null, cpuBusyMs: s.cpuBusyMs?.[i] ?? null }))
      e.frames = lastWindow(e.frames, BOUND_WINDOW_MS)
    }
    for (const [key, entry] of this.streams) {
      const newest = entry.frames[entry.frames.length - 1]
      if (!newest || now - newest.at > STALE_AFTER_MS) this.streams.delete(key)
    }
  }

  reset(): void {
    this.streams.clear()
    this.smoother.reset()
    this.smoothedKey = null
    this.unsupported = false
    this.noticeGiven = false
  }

  /** True once per capture, the first time PresentMon's frames came without a GPU busy column. */
  takeUnsupportedNotice(): boolean {
    if (!this.unsupported || this.noticeGiven) return false
    this.noticeGiven = true
    return true
  }

  /**
   * The badge for the process whose frames the FPS shows (its busiest swap chain). Call it on a steady
   * tick: the smoothing counts by `now`.
   */
  live(pid: number | null, now: number): BoundLive {
    if (this.unsupported) return { status: 'unsupported' }
    let bestKey: string | null = null
    let best: Stored[] = []
    if (pid !== null) {
      for (const [key, entry] of this.streams) {
        if (entry.pid !== pid) continue
        const recent = entry.frames.filter((f) => now - f.at <= STALE_AFTER_MS)
        if (recent.length > best.length) {
          best = recent
          bestKey = key
        }
      }
    }
    if (bestKey !== this.smoothedKey) {
      this.smoother.reset()
      this.smoothedKey = bestKey
    }
    const view = this.smoother.update(bestKey === null ? null : boundWindow(best), now)
    return view === null ? { status: 'collecting' } : { status: 'ok', view }
  }
}
