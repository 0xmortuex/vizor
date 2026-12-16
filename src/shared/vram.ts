/**
 * vram: graphics memory (VRAM) full. The "full" rule, the 30 s rule of the live bar's chip, the tally of
 * one session and the stutter comparison. Pure: no clock, no Node modules; times are passed in.
 */
import { z } from 'zod'

/** Dedicated graphics memory counts as full at this share of its size or above. */
export const VRAM_FULL_SHARE = 0.95
/** The live bar's chip shows once memory has been full this long without a break. */
export const VRAM_CHIP_AFTER_MS = 30_000
/** A session keeps a note only when memory was full at least this long in total. */
export const VRAM_NOTE_MIN_MS = 30_000
/** A gap between two readings longer than this (PC asleep, reader stalled) is not counted as full or not full. */
export const VRAM_MAX_STEP_MS = 15_000
/** The stutter comparison needs this many frames in both parts (full and not full)... */
export const STUTTER_MIN_FRAMES = 3000
/** ...and at least this many spikes while full. */
export const STUTTER_MIN_SPIKES = 5
/** "Clearly higher": the spike rate while full is at least this many times the rate while not full. */
export const STUTTER_FACTOR = 2

export interface VramReading {
  usedBytes: number
  totalBytes: number
}

/** Frames and spikes (frame-stats.ts rules), as counts. */
export interface FramePart {
  frames: number
  spikes: number
}

export function isVramFull(r: VramReading): boolean {
  return r.totalBytes > 0 && r.usedBytes >= VRAM_FULL_SHARE * r.totalBytes
}

/**
 * How many times higher the spike rate was while memory was full than while it was not. Null when it
 * was not clearly higher, or when either part has too few frames to say.
 */
export function stutterRatio(full: FramePart, notFull: FramePart): number | null {
  if (full.frames < STUTTER_MIN_FRAMES || notFull.frames < STUTTER_MIN_FRAMES || full.spikes < STUTTER_MIN_SPIKES) return null
  // No spike at all while not full: one is counted, so the ratio is a floor, never infinite.
  const ratio = full.spikes / full.frames / (Math.max(1, notFull.spikes) / notFull.frames)
  return ratio >= STUTTER_FACTOR ? Math.round(ratio * 10) / 10 : null
}

/** What a session stores (sessions.json, optional `vram`). */
export const vramNoteSchema = z
  .object({
    /** How long dedicated memory was full in total. */
    fullMs: z.number().int().min(0),
    /** The highest use seen, and the card's dedicated memory size. */
    peakBytes: z.number().int().min(0),
    totalBytes: z.number().int().min(1),
    /** See stutterRatio; null when stutter did not clearly match. */
    stutterRatio: z.number().min(1).max(1_000_000).nullable()
  })
  .strict()
export type VramNote = z.infer<typeof vramNoteSchema>

/** One game's run: fed one reading every few seconds with the game's frame totals at that moment. */
export class VramTally {
  private fullMs = 0
  private peakBytes = 0
  private totalBytes = 0
  private lastAt: number | null = null
  private fullSince: number | null = null
  private lastReading: VramReading | null = null
  private prevFrames: FramePart | null = null
  private readonly full: FramePart = { frames: 0, spikes: 0 }
  private readonly notFull: FramePart = { frames: 0, spikes: 0 }

  /**
   * `reading` null = no reading this time (not counted either way). `frameTotals` are the game's running
   * totals (null = no frame capture); what came since the previous call goes to the current state.
   */
  push(at: number, reading: VramReading | null, frameTotals: FramePart | null): void {
    const step = this.lastAt === null ? null : at - this.lastAt
    this.lastAt = at
    const prev = this.prevFrames
    this.prevFrames = frameTotals
    this.lastReading = reading
    if (reading === null || !(reading.totalBytes > 0)) {
      this.fullSince = null
      return
    }
    this.peakBytes = Math.max(this.peakBytes, Math.round(reading.usedBytes))
    this.totalBytes = Math.round(reading.totalBytes)
    const full = isVramFull(reading)
    this.fullSince = full ? (this.fullSince ?? at) : null
    if (step === null || step <= 0 || step > VRAM_MAX_STEP_MS) return
    if (full) this.fullMs += step
    // A total that went down means another frame stream took over: that stretch is not counted.
    if (frameTotals && prev && frameTotals.frames >= prev.frames && frameTotals.spikes >= prev.spikes) {
      const part = full ? this.full : this.notFull
      part.frames += frameTotals.frames - prev.frames
      part.spikes += frameTotals.spikes - prev.spikes
    }
  }

  /** The reading to show on the live bar: memory has been full for VRAM_CHIP_AFTER_MS or longer. */
  live(at: number): VramReading | null {
    return this.fullSince !== null && at - this.fullSince >= VRAM_CHIP_AFTER_MS ? this.lastReading : null
  }

  /** The session's note, or null when memory was not full long enough to matter. */
  note(): VramNote | null {
    if (this.fullMs < VRAM_NOTE_MIN_MS || this.totalBytes <= 0) return null
    return { fullMs: this.fullMs, peakBytes: this.peakBytes, totalBytes: this.totalBytes, stutterRatio: stutterRatio(this.full, this.notFull) }
  }
}
