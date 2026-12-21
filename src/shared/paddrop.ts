/**
 * paddrop: a controller that dropped out during a game and came back. The rule and what a session stores.
 * Pure: no clock, no Node modules; times and the reader are passed in.
 */
import { z } from 'zod'

/** XInput's controller slots, 0-3 (shown as 1-4). */
const PAD_SLOTS = [0, 1, 2, 3] as const
/** A controller back in its slot within this long dropped out; a longer absence means it was switched off or put away. */
export const PAD_BACK_MS = 2 * 60_000
/** Empty slots are looked at only this often: XInput is slow to answer for a slot without a controller. */
export const PAD_EMPTY_EVERY_MS = 5000
/** After a gap between two looks longer than this (PC asleep) everything starts over: a controller that reconnects on wake did not drop. */
const PAD_MAX_STEP_MS = 15_000
/** shortcut: a session keeps its first 100 drops, so its count stops there; store a total too if anyone ever gets near it. */
export const MAX_PAD_DROPS = 100

const padDropSchema = z
  .object({
    slot: z.number().int().min(0).max(3),
    /** When it was first seen missing (epoch ms), and how long until it was back. */
    at: z.number().int().min(0),
    backMs: z.number().int().min(0).max(PAD_BACK_MS)
  })
  .strict()
export type PadDrop = z.infer<typeof padDropSchema>

/** What a session stores (sessions.json, optional `padDrops`). */
export const padDropNoteSchema = z.object({ drops: z.array(padDropSchema).min(1).max(MAX_PAD_DROPS) }).strict()
export type PadDropNote = z.infer<typeof padDropNoteSchema>

/** Follows the four slots, one look a second. */
export class PadDropTracker {
  /** Per slot: 'on', the time it went missing, or null (empty). */
  private slots: ('on' | number | null)[] = PAD_SLOTS.map(() => null)
  private lastAt: number | null = null
  private emptyAt: number | null = null

  /** One look: the drops that ended with it (the controller is back). Raises what `connected` raises. */
  tick(now: number, connected: (slot: number) => boolean): PadDrop[] {
    if (this.lastAt !== null && (now < this.lastAt || now - this.lastAt > PAD_MAX_STEP_MS)) {
      this.slots = PAD_SLOTS.map(() => null)
      this.emptyAt = null
    }
    this.lastAt = now
    const lookAtEmpty = this.emptyAt === null || now - this.emptyAt >= PAD_EMPTY_EVERY_MS
    if (lookAtEmpty) this.emptyAt = now
    const back: PadDrop[] = []
    for (const slot of PAD_SLOTS) {
      let was = this.slots[slot] ?? null
      if (typeof was === 'number' && now - was > PAD_BACK_MS) was = null
      if (was !== null || lookAtEmpty) {
        const on = connected(slot)
        if (on && typeof was === 'number') back.push({ slot, at: was, backMs: now - was })
        if (on) was = 'on'
        else if (was === 'on') was = now
      }
      this.slots[slot] = was
    }
    return back
  }
}
