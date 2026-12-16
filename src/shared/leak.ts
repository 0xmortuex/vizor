/**
 * leak: memory leak watch. The game's memory (RAM: its private bytes; VRAM: its dedicated graphics memory)
 * is sampled every 30 s while it runs; after the session one pure rule says whether it climbed steadily.
 *
 * The rule (findLeak):
 *  - only sessions of LEAK_MIN_SESSION_MS (60 min) or more; the first LEAK_SKIP_MS (10 min, loading) is ignored;
 *  - the rest is cut into 5-min windows, each reduced to its median (a window needs 3 samples);
 *  - a leak is a Theil–Sen slope (median of all pairwise slopes of the window medians, robust to one big jump)
 *    of LEAK_MIN_RATE (0.5 GB/h) or more AND at least LEAK_MIN_RISING (70 %) of consecutive windows rising.
 *    One big jump (flat, jump, flat) fails the second part; ups and downs (sawtooth) fail the first.
 * RAM and VRAM are judged on their own; the session keeps the faster leak.
 *
 * Pure: no clock, no Node modules; times are passed in.
 */
import { z } from 'zod'
import { stutterRatio, type FramePart } from './vram'
import type { SessionRecord } from './sessions'

const GB = 2 ** 30
const HOUR = 60 * 60_000

/** One sample every this often. */
export const LEAK_SAMPLE_MS = 30_000
export const LEAK_MIN_SESSION_MS = HOUR
export const LEAK_SKIP_MS = 10 * 60_000
export const LEAK_WINDOW_MS = 5 * 60_000
const WINDOW_MIN_SAMPLES = 3
/** At least this many windows after the skip (50 min of the shortest session would give 10). */
const MIN_WINDOWS = 8
/** Bytes per hour. */
export const LEAK_MIN_RATE = 0.5 * GB
export const LEAK_MIN_RISING = 0.7
/** "Restart every N hours": N is how long the leak takes to add this much (whole hours, 1 to 12). */
export const LEAK_RESTART_BUDGET = 6 * GB
/** A gap between two samples longer than this (PC asleep) does not count its frames. */
const MAX_FRAME_STEP_MS = 2 * LEAK_SAMPLE_MS

export interface MemPoint {
  at: number
  bytes: number
}

export interface LeakFit {
  /** Bytes per hour. */
  rate: number
  /** The first and the last window's median. */
  fromBytes: number
  toBytes: number
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2
}

/** The rule above, on one kind of memory. `start` is when the game started. Null = no leak (or not judged). */
export function findLeak(points: readonly MemPoint[], start: number): LeakFit | null {
  const end = points.at(-1)?.at
  if (end === undefined || end - start < LEAK_MIN_SESSION_MS) return null
  const from = start + LEAK_SKIP_MS
  const buckets = new Map<number, number[]>()
  for (const p of points) {
    if (p.at < from) continue
    const i = Math.floor((p.at - from) / LEAK_WINDOW_MS)
    const b = buckets.get(i)
    if (b) b.push(p.bytes)
    else buckets.set(i, [p.bytes])
  }
  const wins = [...buckets]
    .filter(([, b]) => b.length >= WINDOW_MIN_SAMPLES)
    .sort(([a], [b]) => a - b)
    .map(([i, b]) => ({ h: ((i + 0.5) * LEAK_WINDOW_MS) / HOUR, y: median(b) }))
  if (wins.length < MIN_WINDOWS) return null
  const slopes: number[] = []
  for (let i = 0; i < wins.length; i++)
    for (let j = i + 1; j < wins.length; j++) {
      const a = wins[i] as (typeof wins)[0]
      const b = wins[j] as (typeof wins)[0]
      slopes.push((b.y - a.y) / (b.h - a.h))
    }
  const rate = median(slopes)
  let rising = 0
  for (let i = 1; i < wins.length; i++) if ((wins[i] as (typeof wins)[0]).y > (wins[i - 1] as (typeof wins)[0]).y) rising++
  if (rate < LEAK_MIN_RATE || rising / (wins.length - 1) < LEAK_MIN_RISING) return null
  return { rate, fromBytes: (wins[0] as (typeof wins)[0]).y, toBytes: (wins.at(-1) as (typeof wins)[0]).y }
}

/** "Restart the game every N hours": how long the leak takes to add LEAK_RESTART_BUDGET, 1 to 12 whole hours. */
export function restartHours(ratePerHour: number): number {
  return Math.min(12, Math.max(1, Math.floor(LEAK_RESTART_BUDGET / ratePerHour)))
}

/** What a session stores (sessions.json, optional `leak`). */
export const leakNoteSchema = z
  .object({
    /** Which memory climbed: the game's RAM (private bytes) or its dedicated graphics memory. */
    kind: z.enum(['ram', 'vram']),
    /** Bytes per hour. */
    ratePerHour: z.number().int().min(1),
    fromBytes: z.number().int().min(0),
    toBytes: z.number().int().min(0),
    /** Stutter was clearly higher after this many hours than before (vram.ts stutterRatio); null when not. */
    stutterAfterH: z.number().int().min(1).max(1000).nullable()
  })
  .strict()
export type LeakNote = z.infer<typeof leakNoteSchema>

export interface LeakSample {
  at: number
  /** Null = not readable this time. */
  ram: number | null
  vram: number | null
  /** Frames and spikes since the previous sample (null = no frame data for that stretch). */
  frames: FramePart | null
}

/**
 * The whole hour after which stutter was clearly higher than before it (the loading part left out), or null
 * when the frame data does not clearly say so. Of several such hours, the one with the sharpest rise
 * (an earlier split also counts the later stutter as "after", so it matches too, more weakly).
 */
export function stutterAfterHours(samples: readonly LeakSample[], start: number): number | null {
  const end = samples.at(-1)?.at ?? start
  let best: { h: number; ratio: number } | null = null
  for (let h = 1; start + h * HOUR < end; h++) {
    const before: FramePart = { frames: 0, spikes: 0 }
    const after: FramePart = { frames: 0, spikes: 0 }
    for (const s of samples) {
      if (!s.frames || s.at < start + LEAK_SKIP_MS) continue
      const part = s.at <= start + h * HOUR ? before : after
      part.frames += s.frames.frames
      part.spikes += s.frames.spikes
    }
    const ratio = stutterRatio(after, before)
    if (ratio !== null && (!best || ratio > best.ratio)) best = { h, ratio }
  }
  return best?.h ?? null
}

/** The session's note from its samples, or null when neither memory leaked. */
export function leakNote(samples: readonly LeakSample[], start: number): LeakNote | null {
  const pick = (kind: 'ram' | 'vram'): MemPoint[] => samples.flatMap((s) => (s[kind] === null ? [] : [{ at: s.at, bytes: s[kind] }]))
  const ram = findLeak(pick('ram'), start)
  const vram = findLeak(pick('vram'), start)
  const [kind, fit] = ram && (!vram || ram.rate >= vram.rate) ? (['ram', ram] as const) : vram ? (['vram', vram] as const) : [null, null]
  if (!kind) return null
  return {
    kind,
    ratePerHour: Math.round(fit.rate),
    fromBytes: Math.round(fit.fromBytes),
    toBytes: Math.round(fit.toBytes),
    stutterAfterH: stutterAfterHours(samples, start)
  }
}

/** One game's run: one sample per LEAK_SAMPLE_MS (ask `due` first, so memory is read only then). */
export class LeakTally {
  private readonly samples: LeakSample[] = []
  private start: number | null = null
  private prevFrames: { at: number; totals: FramePart | null } | null = null

  due(at: number): boolean {
    const last = this.samples.at(-1)
    return !last || at - last.at >= LEAK_SAMPLE_MS
  }

  /** `frameTotals` are the game's running totals (null = no frame capture). */
  push(at: number, ram: number | null, vram: number | null, frameTotals: FramePart | null): void {
    this.start ??= at
    const prev = this.prevFrames
    this.prevFrames = { at, totals: frameTotals }
    // A total that went down means another frame stream took over: that stretch is not counted.
    const frames =
      frameTotals && prev?.totals && at - prev.at <= MAX_FRAME_STEP_MS && frameTotals.frames >= prev.totals.frames && frameTotals.spikes >= prev.totals.spikes
        ? { frames: frameTotals.frames - prev.totals.frames, spikes: frameTotals.spikes - prev.totals.spikes }
        : null
    this.samples.push({ at, ram, vram, frames })
  }

  note(): LeakNote | null {
    return this.start === null ? null : leakNote(this.samples, this.start)
  }
}

/**
 * How many sessions in a row of this game leaked, said once on the newest of them: a count of 2 or more
 * on the session `id` when it leaked, the game's previous judged sessions leaked too, and its next judged
 * session (if any) did not. Sessions shorter than LEAK_MIN_SESSION_MS were not judged and are skipped.
 * `sessions` is the history, oldest first.
 */
export function leakStreak(sessions: readonly SessionRecord[], id: string): number | null {
  const at = sessions.findIndex((s) => s.id === id)
  const me = sessions[at]
  if (!me?.leak) return null
  const judged = (s: SessionRecord): boolean => s.gameId === me.gameId && s.durationMs >= LEAK_MIN_SESSION_MS
  const next = sessions.slice(at + 1).find(judged)
  if (next?.leak) return null
  let n = 1
  for (let i = at - 1; i >= 0; i--) {
    const s = sessions[i] as SessionRecord
    if (!judged(s)) continue
    if (!s.leak) break
    n++
  }
  return n >= 2 ? n : null
}
