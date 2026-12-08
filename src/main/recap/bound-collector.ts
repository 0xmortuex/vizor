/**
 * bound: what limited each game run's FPS and how much it stuttered, for the game recap. It listens to
 * the same frame hooks as the session summary (extras/frames.ts): `framesWithBound` wraps them, so the
 * controller is unchanged. A run is kept per swap chain (src/shared/bound-recap.ts BoundRun); when the
 * run ends, the one with the most frames is parked for the recap, which takes it by the game's exe.
 */
import type { FrameHooks } from '../controller'
import type { FpsFrameStream } from '../helper/protocol'
import { BoundRun, type BoundRunData } from '../../shared/bound-recap'

type Batch = Pick<FpsFrameStream, 'pid' | 'swapChain' | 'gpuBusyMs' | 'cpuBusyMs'> & { frametimesMs: readonly number[] }

/** Swap chains followed per game run; more are ignored (a game has one or two). */
const MAX_STREAMS = 6
/** Finished runs waiting for their recap; the oldest is dropped. */
const MAX_FINISHED = 8

const key = (exe: string): string => exe.toLowerCase()

export class BoundCollector {
  private readonly running = new Map<string, Map<string, BoundRun>>()
  private readonly finished = new Map<string, BoundRunData>()

  begin(exe: string): void {
    this.running.set(key(exe), new Map())
    this.finished.delete(key(exe))
  }

  onFrames(exe: string, streams: readonly Batch[]): void {
    const runs = this.running.get(key(exe))
    if (!runs) return
    for (const s of streams) {
      const k = `${s.pid}:${s.swapChain}`
      let run = runs.get(k)
      if (!run) {
        if (runs.size >= MAX_STREAMS) continue
        run = new BoundRun()
        runs.set(k, run)
      }
      const r = run
      s.frametimesMs.forEach((ms, i) => r.add({ ms, gpuBusyMs: s.gpuBusyMs?.[i] ?? null, cpuBusyMs: s.cpuBusyMs?.[i] ?? null }))
    }
  }

  /** The run ended: park its busiest swap chain for the recap. */
  end(exe: string): void {
    const runs = this.running.get(key(exe))
    if (!runs) return
    this.running.delete(key(exe))
    let best: BoundRun | null = null
    for (const r of runs.values()) if (best === null || r.frames > best.frames) best = r
    if (best === null) return
    this.finished.delete(key(exe))
    this.finished.set(key(exe), best.data())
    while (this.finished.size > MAX_FINISHED) {
      const oldest = this.finished.keys().next().value as string
      this.finished.delete(oldest)
    }
  }

  /** The finished run of this exe (once), or null when it had no frames. */
  take(exe: string): BoundRunData | null {
    const d = this.finished.get(key(exe)) ?? null
    this.finished.delete(key(exe))
    return d
  }
}

/** The frame hooks, with the collector listening. The inner hooks run first, exactly as before. */
export function framesWithBound(inner: FrameHooks, bound: BoundCollector): FrameHooks {
  return {
    begin(exe) {
      inner.begin(exe)
      bound.begin(exe)
    },
    onFrames(exe, streams) {
      inner.onFrames(exe, streams)
      bound.onFrames(exe, streams)
    },
    take(exe) {
      const summary = inner.take(exe)
      bound.end(exe)
      return summary
    }
  }
}
