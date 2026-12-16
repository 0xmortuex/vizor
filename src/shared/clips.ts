/**
 * clips: Discord's Clips recorder (discord_clips.exe, with its moment-detection AI) can take half a CPU core
 * while a game runs. While a game session runs, Vizor reads the recorder's CPU time (kernel + user) about every
 * CLIPS_SAMPLE_MS from the process list the app already polls, and averages it over the time it ran.
 *
 * The rule (ClipsTally.judge): the recorder counts when it ran CLIPS_MIN_RUN_MS (1 min) or more of the session
 * AND averaged CLIPS_MIN_PCT (10 %) of one core or more. Why: under 10 % of a core it is background noise on any
 * gaming CPU (Discord's own client idles at a few %); with the AI on it was measured at 56 %. One minute keeps a
 * start-up burst from counting.
 * Then: one notification per game (ever, remembered in discord-clips.json) and the session keeps `clips`.
 *
 * Pure: no clock, no Node modules; times are passed in.
 */
import { z } from 'zod'

/** The recorder's program, as the process list names it (lower case). */
export const CLIPS_EXE = 'discord_clips.exe'
/** One CPU read every this often (the process list itself is polled every 2 s). */
export const CLIPS_SAMPLE_MS = 30_000
export const CLIPS_MIN_RUN_MS = 60_000
/** Percent of one CPU core. */
export const CLIPS_MIN_PCT = 10
/** A gap between two reads longer than this (PC asleep, the recorder restarted) is not counted. */
const MAX_STEP_MS = 3 * CLIPS_SAMPLE_MS

/** What a session stores (sessions.json, optional `clips`; unversioned). */
export const clipsNoteSchema = z
  .object({
    /** The recorder's average CPU use while it ran, in percent of one core (can pass 100 on several cores). */
    cpuPct: z.number().int().min(0).max(25600)
  })
  .strict()
export type ClipsNote = z.infer<typeof clipsNoteSchema>

/** One game's run: the recorder's CPU time between reads, summed only over stretches it ran throughout. */
export class ClipsTally {
  private prev: { at: number; cpu: ReadonlyMap<number, number> } | null = null
  private runMs = 0
  private cpuMs = 0

  /**
   * One read: the recorder's processes' total CPU time so far (ms), by PID; empty = it does not run.
   * Only a PID seen in both reads counts (a new process's CPU before its first read is not known).
   */
  push(at: number, cpu: ReadonlyMap<number, number>): void {
    const p = this.prev
    if (p && cpu.size > 0 && p.cpu.size > 0 && at > p.at && at - p.at <= MAX_STEP_MS) {
      let used = 0
      let both = false
      for (const [pid, ms] of cpu) {
        const before = p.cpu.get(pid)
        if (before === undefined || ms < before) continue
        used += ms - before
        both = true
      }
      if (both) {
        this.runMs += at - p.at
        this.cpuMs += used
      }
    }
    this.prev = cpu.size > 0 ? { at, cpu } : null
  }

  /** The note when the recorder ran long enough and busy enough, else null. */
  judge(): ClipsNote | null {
    if (this.runMs < CLIPS_MIN_RUN_MS) return null
    const pct = (this.cpuMs / this.runMs) * 100
    return pct >= CLIPS_MIN_PCT ? { cpuPct: Math.round(pct) } : null
  }
}

// ---- discord-clips.json: the games already told about (one notification per game, ever) ----

export const CLIPS_FILE = 'discord-clips.json'
export const CLIPS_FILE_VERSION = 1
export const MAX_CLIPS_TOLD = 2000

export const clipsFileSchema = z
  .object({
    version: z.literal(CLIPS_FILE_VERSION),
    /** Game ids whose notification was shown (oldest first; the oldest are dropped past MAX_CLIPS_TOLD). */
    told: z.array(z.string().min(1).max(64)).max(MAX_CLIPS_TOLD)
  })
  .strict()
export type ClipsFile = z.infer<typeof clipsFileSchema>

export function createDefaultClipsFile(): ClipsFile {
  return { version: CLIPS_FILE_VERSION, told: [] }
}

/** The file with this game told, or null when it was told before (no second notification). */
export function takeTell(file: ClipsFile, gameId: string): ClipsFile | null {
  if (file.told.includes(gameId)) return null
  return { ...file, told: [...file.told, gameId].slice(-MAX_CLIPS_TOLD) }
}
