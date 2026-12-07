/**
 * The Vex link: Vizor tells the owner's Vex browser which game it sees, so Vex can turn on its Game
 * mode (and its Streamer mode while OBS streams). Vizor writes ONE small file, vex-bridge.json, in its
 * data folder; Vex only reads it. The contract is Vex's docs/gcc-bridge.md (version 1), summed up in
 * docs/vex-bridge.md here.
 *
 * Two files:
 * - vex-link.json (its own version): the switch "Tell Vex what I'm playing". Off by default.
 * - vex-bridge.json: the export itself, written by src/main/vexbridge. Live state, never backed up.
 *
 * Pure module: schemas, limits and the state shown on the Settings card.
 */
import { z } from 'zod'

export const VEXLINK_FILE = 'vex-link.json'
export const VEXLINK_FILE_VERSION = 1

/** The file Vex reads, in Vizor's data folder (%APPDATA%\vizor). */
export const BRIDGE_FILE = 'vex-bridge.json'
export const BRIDGE_VERSION = 1
/** The folder (under %APPDATA%) where Vex looks for BRIDGE_FILE. */
export const VEX_READS_FOLDER = 'vizor'
export const MAX_BRIDGE_BYTES = 64 * 1024
export const MAX_RECENT_CLIPS = 50
/** Vex's own limits (its parser refuses longer text). */
export const MAX_GAME_NAME = 120
export const MAX_EXE = 260
export const MAX_PROFILE = 80
export const MAX_CLIPS_DIR = 1024

export const vexLinkFileSchema = z
  .object({
    version: z.literal(VEXLINK_FILE_VERSION),
    /** Write vex-bridge.json. Off until the person turns it on. */
    enabled: z.boolean()
  })
  .strict()
export type VexLinkFile = z.infer<typeof vexLinkFileSchema>

export function createDefaultVexLink(): VexLinkFile {
  return { version: VEXLINK_FILE_VERSION, enabled: false }
}

// ---- vex-bridge.json (contract version 1) ---------------------------------------------------------

const noControl = (max: number): z.ZodString =>
  z
    .string()
    .max(max)
    .refine((v) => ![...v].some((c) => c.charCodeAt(0) < 0x20), 'has a control character')

export const bridgeGameSchema = z
  .object({
    name: noControl(MAX_GAME_NAME).min(1),
    exe: noControl(MAX_EXE).nullable(),
    running: z.boolean()
  })
  .strict()
export type BridgeGame = z.infer<typeof bridgeGameSchema>

export const bridgeClipSchema = z
  .object({
    /** A file name inside clipsDir, not a path. */
    file: noControl(260)
      .min(1)
      .regex(/^[^\\/]*$/, 'is a path, not a file name'),
    game: noControl(120).optional(),
    session: noControl(120).optional(),
    at: z.iso.datetime()
  })
  .strict()
export type BridgeClip = z.infer<typeof bridgeClipSchema>

/** What Vizor writes. Fields Vizor has no source for are left out (all optional in the contract). */
export const bridgeFileSchema = z
  .object({
    version: z.literal(BRIDGE_VERSION),
    updatedAt: z.iso.datetime(),
    game: bridgeGameSchema.nullable(),
    profile: noControl(MAX_PROFILE).min(1).optional(),
    streamer: z.boolean().optional(),
    capture: z.boolean().optional(),
    clipsDir: noControl(MAX_CLIPS_DIR).min(1).optional(),
    recentClips: z.array(bridgeClipSchema).max(MAX_RECENT_CLIPS).optional()
  })
  .strict()
export type BridgeFile = z.infer<typeof bridgeFileSchema>

/** What the Settings card shows ('vexlink:get', 'vexlink:state'). */
export interface VexLinkState {
  enabled: boolean
  /** vex-link.json could not be read: the switch stays off until it is reset. */
  loadError: string | null
  safeMode: boolean
  /** Where Vizor writes the file. */
  filePath: string
  /** Where Vex reads it (%APPDATA%\vizor\vex-bridge.json). */
  vexPath: string
  /** The two are the same file: false when Vizor's data folder is somewhere else (then Vex does not see it). */
  vexSees: boolean
  /** The last file written (or, in safe mode, that would have been written), with its time. */
  written: BridgeFile | null
  /** The last failure to build or write the file; cleared by the next good write. */
  lastError: string | null
}
