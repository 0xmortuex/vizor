/**
 * latbadge: the PresentMode of the game's frames, fed with the same batches as the FPS tracker
 * (fps.ts). Only the newest PRESENT_MODE_WINDOW_MS of frame time is kept per swap chain. Pure: time is
 * passed in.
 */
import type { FpsFrameStream } from '../helper/protocol'
import { dominantPresentMode, expandModeRuns, PRESENT_MODE_WINDOW_MS, type ModeFrame, type PresentModeView } from '../../shared/present-mode'
import { STALE_AFTER_MS } from './fps'

interface Stored extends ModeFrame {
  at: number
}

export class PresentModeTracker {
  private streams = new Map<string, { pid: number; frames: Stored[] }>()

  /** Add a batch of frames that arrived at `now`. Streams without modes (no PresentMode column) are skipped. Raises when the modes do not match the frames. */
  add(streams: readonly FpsFrameStream[], now: number): void {
    for (const s of streams) {
      if (s.modes === undefined) continue
      const modes = expandModeRuns(s.modes, s.frametimesMs.length)
      const key = `${s.pid}:${s.swapChain}`
      let entry = this.streams.get(key)
      if (!entry) {
        entry = { pid: s.pid, frames: [] }
        this.streams.set(key, entry)
      }
      s.frametimesMs.forEach((ms, i) => entry.frames.push({ at: now, ms, mode: modes[i] as string }))
      entry.frames = keepWindow(entry.frames)
    }
    for (const [key, entry] of this.streams) {
      const newest = entry.frames[entry.frames.length - 1]
      if (!newest || now - newest.at > STALE_AFTER_MS) this.streams.delete(key)
    }
  }

  reset(): void {
    this.streams.clear()
  }

  /**
   * The dominant mode of the process whose frames the FPS shows (its busiest swap chain), null while
   * it has presented no frame with a mode lately.
   */
  view(pid: number | null, now: number): PresentModeView | null {
    if (pid === null) return null
    let best: Stored[] | null = null
    let bestCount = 0
    for (const entry of this.streams.values()) {
      if (entry.pid !== pid) continue
      const recent = entry.frames.filter((f) => now - f.at <= STALE_AFTER_MS)
      if (recent.length > bestCount) {
        best = recent
        bestCount = recent.length
      }
    }
    return best === null ? null : dominantPresentMode(best)
  }
}

/** The newest frames covering the window (the one crossing its edge included). */
function keepWindow(frames: Stored[]): Stored[] {
  let sum = 0
  let i = frames.length - 1
  for (; i >= 0; i--) {
    sum += (frames[i] as Stored).ms
    if (sum > PRESENT_MODE_WINDOW_MS) break
  }
  return frames.slice(Math.max(0, i))
}
