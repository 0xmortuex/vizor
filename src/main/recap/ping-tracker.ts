/**
 * Collects the network quality monitor's samples for each running game, so the game's recap can say what
 * the ping was. It never starts a probe: it only reads what the monitor measured anyway (Network page open,
 * or "monitor while a game runs" on). No samples means "not measured", never a guessed number.
 *
 * Which target: the game's own first server when the Network page lists one, else the first target of
 * the list. A game server that appears later replaces a general target (its samples are about the game).
 */
import type { NetqTargetData } from '../../shared/netq'
import { median } from '../../shared/regression'
import type { RecapPing } from '../../shared/recap'
import { qualityStats, VERDICT_LIMITS, verdictFor } from '../netq/stats'

/** At most this many samples per game are kept (12 hours at the monitor's 2 s gaming rate); older ones are dropped. */
export const MAX_RUN_SAMPLES = 21_600

interface Run {
  startedMs: number
  target: Pick<NetqTargetData, 'id' | 'label' | 'host' | 'method' | 'source'> | null
  /** The newest sample time taken from the target. */
  lastAt: number
  samples: (number | null)[]
  /** The PC clock (ms) of each sample, same order (lagwhy). */
  times: number[]
}

function pickTarget(gameId: string, targets: readonly NetqTargetData[]): NetqTargetData | null {
  const own = targets.find((t) => t.source === 'game' && t.id.startsWith(`game-${gameId}-`))
  return own ?? targets.find((t) => t.source !== 'game') ?? null
}

/** The spike threshold for a run with this median: the Network page's "slow tail" rule. */
export function spikeThreshold(medianMs: number): number {
  return Math.max(medianMs * VERDICT_LIMITS.spikyP95Ratio, medianMs + VERDICT_LIMITS.spikyP95ExtraMs)
}

// lagwhy: begin
/**
 * The longest stretch of consecutive answers at or above `threshold` (two or more; a lost probe ends it),
 * with when it started, how long it lasted and its peak. Its length is first-to-last plus one usual gap
 * between samples. Null when there is no such stretch or the times are missing.
 */
export function worstStretch(samples: readonly (number | null)[], times: readonly number[], threshold: number | null): RecapPing['worst'] {
  if (threshold === null || times.length !== samples.length || samples.length < 2) return null
  const gaps: number[] = []
  for (let i = 1; i < times.length; i++) {
    const g = (times[i] as number) - (times[i - 1] as number)
    if (g > 0) gaps.push(g)
  }
  const gap = median(gaps) ?? 0
  let best: { from: number; to: number; peak: number } | null = null
  let from = -1
  let peak = 0
  const close = (to: number): void => {
    if (from < 0 || to - from < 1) return
    const len = (times[to] as number) - (times[from] as number)
    const bestLen = best === null ? -1 : (times[best.to] as number) - (times[best.from] as number)
    if (len > bestLen || (len === bestLen && best !== null && peak > best.peak)) best = { from, to, peak }
  }
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]
    if (v !== null && v !== undefined && v >= threshold) {
      if (from < 0) {
        from = i
        peak = v
      } else peak = Math.max(peak, v)
      continue
    }
    close(i - 1)
    from = -1
  }
  close(samples.length - 1)
  const b = best as { from: number; to: number; peak: number } | null
  if (b === null) return null
  const startMs = times[b.from] as number
  const seconds = Math.max(1, Math.round(((times[b.to] as number) - startMs + gap) / 1000))
  return { at: new Date(startMs).toISOString(), seconds, peakMs: Math.round(b.peak * 10) / 10, samples: b.to - b.from + 1 }
}
// lagwhy: end

export function summarizePing(target: NonNullable<Run['target']>, samples: readonly (number | null)[], times: readonly number[] = []): RecapPing | null {
  if (samples.length === 0) return null
  const stats = qualityStats(samples.map((ms) => ({ at: 0, ms })))
  const ok = samples.filter((v): v is number => v !== null)
  const med = median(ok)
  const threshold = med === null ? null : spikeThreshold(med)
  return {
    target: target.label.slice(0, 120),
    host: target.host.slice(0, 260),
    method: target.method,
    source: target.source,
    samples: stats.count,
    received: stats.received,
    lossPercent: stats.lossPercent,
    avgMs: stats.avg,
    medianMs: med,
    p95Ms: stats.p95,
    minMs: stats.min,
    maxMs: stats.max,
    jitterMs: stats.jitter,
    spikes: threshold === null ? 0 : ok.filter((v) => v >= threshold).length,
    spikeThresholdMs: threshold,
    verdict: verdictFor(stats).kind,
    worst: worstStretch(samples, times, threshold) // lagwhy
  }
}

export class RecapPingTracker {
  private readonly runs = new Map<string, Run>()

  /** A game started: collect from now on. A game already tracked keeps its run. */
  start(gameId: string, nowMs: number): void {
    if (!this.runs.has(gameId)) this.runs.set(gameId, { startedMs: nowMs, target: null, lastAt: nowMs - 1, samples: [], times: [] })
  }

  tracking(gameId: string): boolean {
    return this.runs.has(gameId)
  }

  /** The monitor took a round of samples. */
  observe(targets: readonly NetqTargetData[]): void {
    for (const [gameId, run] of this.runs) {
      const pick = pickTarget(gameId, targets)
      if (!pick) continue
      const switchTo = run.target === null || (run.target.id !== pick.id && (pick.source === 'game' || !targets.some((t) => t.id === run.target?.id)))
      if (switchTo) {
        run.target = { id: pick.id, label: pick.label, host: pick.host, method: pick.method, source: pick.source }
        run.samples = []
        run.times = [] // lagwhy
        run.lastAt = run.startedMs - 1
      }
      const target = targets.find((t) => t.id === run.target?.id)
      if (!target) continue
      for (const s of target.samples) {
        if (s.at <= run.lastAt || s.at < run.startedMs) continue
        run.samples.push(s.ms)
        run.times.push(s.at) // lagwhy
        run.lastAt = s.at
      }
      if (run.samples.length > MAX_RUN_SAMPLES) run.samples.splice(0, run.samples.length - MAX_RUN_SAMPLES)
      if (run.times.length > MAX_RUN_SAMPLES) run.times.splice(0, run.times.length - MAX_RUN_SAMPLES) // lagwhy
    }
  }

  /** The game ended: its ping summary (null when nothing was measured). The run is forgotten. */
  take(gameId: string): RecapPing | null {
    const run = this.runs.get(gameId)
    this.runs.delete(gameId)
    if (!run || run.target === null) return null
    return summarizePing(run.target, run.samples, run.times) // lagwhy: times
  }
}
