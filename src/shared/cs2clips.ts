/**
 * cs2clips: automatic clips of the person's own CS2 kills, through Valve's Game State Integration (GSI).
 *
 * - Vizor writes `gamestate_integration_vizor.cfg` into CS2's `game\csgo\cfg` folder. CS2 reads it at
 *   start and then POSTs its game state (JSON) to Vizor's listener on 127.0.0.1, with the token from the
 *   file. GSI is read-only and made by Valve for this: no injection, no memory reading.
 * - On the person's own kill, Vizor waits a short delay and saves OBS's replay buffer through the existing
 *   OBS connection (src/main/obs). Kills inside the delay are merged into one clip (a multi-kill).
 *
 * cs2clips.json keeps the switches, the listener's port and token, the file Vizor wrote (to remove
 * exactly that file) and the clips saved. Pure module: the main process and the renderer share it.
 */
import { z } from 'zod'

export const CS2CLIPS_FILE = 'cs2clips.json'
export const CS2CLIPS_FILE_VERSION = 1
/** The file name CS2 looks for (gamestate_integration_*.cfg) in game\csgo\cfg. */
export const GSI_CFG_NAME = 'gamestate_integration_vizor.cfg'
/** CS2's Steam app id. */
export const CS2_APP_ID = 730
export const CS2CLIPS_DELAY_DEFAULT_MS = 3000
export const CS2CLIPS_DELAY_MIN_MS = 1000
export const CS2CLIPS_DELAY_MAX_MS = 10000
/** Clips kept in the file (newest last). */
export const CS2CLIPS_MAX_CLIPS = 200
/** The listener's port is picked from this range when the file is installed. */
export const GSI_PORT_MIN = 20000
export const GSI_PORT_MAX = 60000

const isoSchema = z.string().min(1).max(40)

export const cs2ClipSchema = z
  .object({
    id: z.string().min(1).max(64),
    /** When the clip was saved (ISO). */
    at: isoSchema,
    kills: z.number().int().min(1).max(10),
    map: z.string().max(100).nullable(),
    /** The file OBS saved, once OBS said it; null when OBS did not name it. */
    path: z.string().min(1).max(1000).nullable()
  })
  .strict()
export type Cs2Clip = z.infer<typeof cs2ClipSchema>

/** The file Vizor wrote: removing deletes exactly this file, and only while its text is still Vizor's. */
export const cs2InstalledSchema = z
  .object({
    path: z.string().min(1).max(1000),
    /** SHA-256 of the text Vizor wrote (hex). */
    sha256: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()
export type Cs2Installed = z.infer<typeof cs2InstalledSchema>

export const cs2ClipsFileSchema = z
  .object({
    version: z.literal(CS2CLIPS_FILE_VERSION),
    enabled: z.boolean(),
    delayMs: z.number().int().min(CS2CLIPS_DELAY_MIN_MS).max(CS2CLIPS_DELAY_MAX_MS),
    /** Only clip two kills or more (merged inside the delay). */
    onlyMulti: z.boolean(),
    /** The listener's port and the token CS2 sends; made when the file is installed, cleared when it is removed. */
    gsi: z.object({ port: z.number().int().min(GSI_PORT_MIN).max(GSI_PORT_MAX), token: z.string().regex(/^[0-9a-f]{32}$/) }).strict().nullable(),
    installed: cs2InstalledSchema.nullable(),
    clips: z.array(cs2ClipSchema).max(CS2CLIPS_MAX_CLIPS)
  })
  .strict()
export type Cs2ClipsFile = z.infer<typeof cs2ClipsFileSchema>

export function createDefaultCs2ClipsFile(): Cs2ClipsFile {
  return { version: CS2CLIPS_FILE_VERSION, enabled: false, delayMs: CS2CLIPS_DELAY_DEFAULT_MS, onlyMulti: false, gsi: null, installed: null, clips: [] }
}

export const cs2ClipsPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    delayMs: z.number().int().min(CS2CLIPS_DELAY_MIN_MS).max(CS2CLIPS_DELAY_MAX_MS).optional(),
    onlyMulti: z.boolean().optional()
  })
  .strict()
export type Cs2ClipsPatch = z.infer<typeof cs2ClipsPatchSchema>

/**
 * The cfg file in CS2's folder:
 * - present: Vizor's file is there, unchanged.
 * - absent: no Vizor file.
 * - changed: a file with that name is there but its text is not what Vizor wrote (it is never deleted).
 */
export type Cs2CfgState = 'present' | 'absent' | 'changed'

/** What the Settings card reads. */
export interface Cs2ClipsState {
  enabled: boolean
  delayMs: number
  onlyMulti: boolean
  loadError: string | null
  /** CS2's cfg folder, or null when CS2 was not found. */
  cfgDir: string | null
  /** Why CS2 could not be looked for (Steam's files unreadable); null when the search ran. */
  findError: string | null
  cfg: Cs2CfgState
  /** The full path of Vizor's cfg file (when CS2 was found). */
  cfgPath: string | null
  /** The file Vizor wrote, where it wrote it (CS2 may have moved since); `file` null: it could not be read. */
  installed: { path: string; file: Cs2CfgState | null } | null
  listening: boolean
  /** Why the listener could not start (the port is taken, ...). */
  listenError: string | null
  port: number | null
  obsConnected: boolean
  /** OBS's replay buffer: running, stopped, or not available (null). */
  replayBuffer: boolean | null
  /** When CS2 last sent its state (ISO), this run of Vizor. */
  lastSeenAt: string | null
  /** Kills waiting for the delay to end. */
  pendingKills: number
  /** The newest clips (newest first, at most 10). */
  recent: Cs2Clip[]
  safeMode: boolean
}

/** The text of the GSI cfg file (Valve's KeyValues format). Only what Vizor needs is asked for. */
export function gsiCfgText(port: number, token: string): string {
  return [
    '"Vizor clips"',
    '{',
    `  "uri" "http://127.0.0.1:${port}/"`,
    '  "timeout" "1.1"',
    '  "buffer" "0.1"',
    '  "throttle" "0.1"',
    '  "heartbeat" "30.0"',
    '  "auth"',
    '  {',
    `    "token" "${token}"`,
    '  }',
    '  "data"',
    '  {',
    '    "provider" "1"',
    '    "map" "1"',
    '    "player_id" "1"',
    '    "player_state" "1"',
    '    "player_match_stats" "1"',
    '  }',
    '}',
    ''
  ].join('\r\n')
}

/** The clips saved between two times (ISO, inclusive), oldest first. */
export function clipsBetween(clips: readonly Cs2Clip[], from: string, to: string): Cs2Clip[] {
  const a = Date.parse(from)
  const b = Date.parse(to)
  return clips.filter((c) => {
    const at = Date.parse(c.at)
    return at >= a && at <= b
  })
}
