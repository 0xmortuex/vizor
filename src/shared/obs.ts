/**
 * OBS Studio through obs-websocket v5 (OBS 28 and newer ship it; Tools › WebSocket Server Settings).
 * Vizor never replaces OBS: it connects to the person's own OBS, and only does what they asked for
 * (a game profile's start/stop and scene, the clip hotkey, the REC dot in the overlay).
 *
 * obs.json keeps the connection (host, port, connect at start), the clip hotkey and the overlay switch.
 * The password is NOT in it: it is kept encrypted with Windows DPAPI (Electron safeStorage) in
 * obs-password.bin, which is never part of a settings backup.
 *
 * Pure module (schemas, stats arithmetic, wording keys): the main process and the renderer share it.
 */
import { z } from 'zod'

export const OBS_FILE = 'obs.json'
export const OBS_FILE_VERSION = 1
/** The encrypted password (DPAPI through Electron safeStorage). Not a JSON data file. */
export const OBS_SECRET_FILE = 'obs-password.bin'
export const OBS_DEFAULT_HOST = '127.0.0.1'
export const OBS_DEFAULT_PORT = 4455
/** The obs-websocket RPC version this client speaks (obs-websocket 5.x). */
export const OBS_RPC_VERSION = 1
/** Clip paths kept per recap. */
export const OBS_MAX_CLIPS = 50

const hostSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9.\-:[\]]+$/, 'a host name or an IP address')

export const obsFileSchema = z
  .object({
    version: z.literal(OBS_FILE_VERSION),
    host: hostSchema,
    port: z.number().int().min(1).max(65535),
    /** Connect when Vizor starts and reconnect when OBS comes back. Set by Connect, cleared by Disconnect. */
    autoConnect: z.boolean(),
    /** "Save the last N seconds" (SaveReplayBuffer); null = no key. */
    clipHotkey: z.string().min(1).max(80).nullable(),
    /** Show the REC dot and OBS's dropped frames in the in-game overlay. */
    overlay: z.boolean()
  })
  .strict()
export type ObsFile = z.infer<typeof obsFileSchema>

export function createDefaultObsFile(): ObsFile {
  return { version: OBS_FILE_VERSION, host: OBS_DEFAULT_HOST, port: OBS_DEFAULT_PORT, autoConnect: false, clipHotkey: null, overlay: false }
}

export const obsPatchSchema = z
  .object({
    host: hostSchema.optional(),
    port: z.number().int().min(1).max(65535).optional(),
    overlay: z.boolean().optional()
  })
  .strict()
export type ObsPatch = z.infer<typeof obsPatchSchema>

/** Why a connection failed, as a fixed code (the words are `obs.err.<code>`). */
export const OBS_ERROR_CODES = [
  /** Nothing answers on the port and obs64.exe is not running. */
  'not-running',
  /** OBS is running but nothing answers on the port: its WebSocket server is off (or uses another port). */
  'ws-off',
  /** Nothing answers on the port (whether OBS runs could not be checked). */
  'refused',
  /** OBS asks for a password and none is saved. */
  'auth-needed',
  /** OBS refused the password. */
  'auth-failed',
  /** OBS answered in an older protocol (obs-websocket 4.x, OBS 27 or older). */
  'too-old',
  'timeout',
  /** The connection closed (OBS quit, the server was switched off). */
  'closed',
  /** The person disconnected Vizor in OBS's session list ("Kick"): Vizor does not reconnect by itself. */
  'kicked', // obscheck
  /** The password could not be decrypted on this PC (another Windows account, a reinstall). */
  'secret',
  'other'
] as const
export type ObsErrorCode = (typeof OBS_ERROR_CODES)[number]

export interface ObsProblem {
  code: ObsErrorCode
  /** Details for the log and Debug (OBS's own words, the socket error). Never holds the password. */
  detail: string
}

export type ObsConnState = 'off' | 'connecting' | 'connected' | 'error'

/** One GetStats answer, the numbers Vizor uses. */
export interface ObsStats {
  activeFps: number
  /** Frames OBS skipped because rendering lagged (GPU busy). */
  renderSkippedFrames: number
  renderTotalFrames: number
  /** Frames the encoder skipped (encoder overloaded). */
  outputSkippedFrames: number
  outputTotalFrames: number
}

/** What the overlay draws (null = draw nothing). Percentages are over the last few samples. */
export interface ObsOverlay {
  recording: boolean
  replayBuffer: boolean
  /** Encoder skipped frames, percent of the recent frames; null before two samples. */
  encodeDropPercent: number | null
  /** Render skipped frames, percent; null before two samples. */
  renderDropPercent: number | null
}

/** What the Settings card reads. */
export interface ObsState {
  file: ObsFile
  loadError: string | null
  passwordSaved: boolean
  /** Windows can encrypt the password (DPAPI); false: no password can be saved. */
  encryptionAvailable: boolean
  conn: ObsConnState
  problem: ObsProblem | null
  obsVersion: string | null
  websocketVersion: string | null
  recording: boolean
  /** null: OBS's replay buffer is not available (switched off in OBS › Settings › Output). */
  replayBuffer: boolean | null
  /** The replay buffer's length from OBS (seconds), when OBS says it. */
  replaySeconds: number | null
  scenes: string[]
  currentScene: string | null
  stats: ObsStats | null
  hotkeyProblem: string | null
  /** The last clip saved while Vizor was connected. */
  lastClip: string | null
  safeMode: boolean
  /** Safe mode: a built-in fake OBS answers, nothing on this PC is reached. */
  fake: boolean
}

// ---- per-game actions (part of the game profile, src/shared/profiles.ts) ----------------------------

export const OBS_START_ACTIONS = ['none', 'record', 'replay'] as const
export type ObsStartAction = (typeof OBS_START_ACTIONS)[number]

/** A game's OBS choice. null in the profile = "Don't change". */
export const profileObsSchema = z
  .object({
    /** On game start: start recording, start the replay buffer, or nothing. */
    start: z.enum(OBS_START_ACTIONS),
    /** Switch to this scene while the game runs; null = leave the scene. */
    scene: z.string().min(1).max(200).nullable()
  })
  .strict()
export type ProfileObs = z.infer<typeof profileObsSchema>

/** A choice that does nothing is no choice. */
export function obsChoiceIsEmpty(o: ProfileObs): boolean {
  return o.start === 'none' && o.scene === null
}

/** The fixed code of what the choice wants (kept in the change journal, never translated). */
export function obsWantedCode(o: ProfileObs): string {
  const parts = [o.start === 'record' ? 'record on' : o.start === 'replay' ? 'replay on' : null, o.scene !== null ? `scene ${o.scene}` : null].filter((p): p is string => p !== null)
  return `obs ${parts.join(', ')}`.slice(0, 200)
}

/** The fixed code of OBS now, for the parts a choice touches. */
export function obsNowCode(o: ProfileObs, now: { recording: boolean; replayBuffer: boolean | null; currentScene: string | null }): string {
  const parts = [
    o.start === 'record' ? `record ${now.recording ? 'on' : 'off'}` : null,
    o.start === 'replay' ? `replay ${now.replayBuffer ? 'on' : 'off'}` : null,
    o.scene !== null ? `scene ${now.currentScene ?? '-'}` : null
  ].filter((p): p is string => p !== null)
  return `obs ${parts.join(', ')}`.slice(0, 200)
}

/** What a profile step started, kept to put back exactly that (and nothing the person started). */
export const obsTokenSchema = z
  .object({
    startedRecord: z.boolean(),
    startedReplay: z.boolean(),
    /** The scene before; null when Vizor did not switch it. */
    prevScene: z.string().max(200).nullable(),
    /** The scene Vizor switched to; null when it did not. */
    setScene: z.string().max(200).nullable()
  })
  .strict()
export type ObsToken = z.infer<typeof obsTokenSchema>

// ---- the recap ----------------------------------------------------------------------------------

export const recapObsSchema = z
  .object({
    /** Clips saved while the game ran (newest last, at most OBS_MAX_CLIPS kept). */
    clips: z.array(z.string().min(1).max(1000)).max(OBS_MAX_CLIPS),
    clipCount: z.number().int().min(0),
    /** Frames over the session (sums of the rises between samples). */
    outputTotal: z.number().int().min(0),
    outputSkipped: z.number().int().min(0),
    renderTotal: z.number().int().min(0),
    renderSkipped: z.number().int().min(0)
  })
  .strict()
export type RecapObs = z.infer<typeof recapObsSchema>

/** Percent of skipped frames, or null when there were no frames. */
export function dropPercent(skipped: number, total: number): number | null {
  if (total <= 0) return null
  return Math.min(100, (skipped / total) * 100)
}

/** The recap's OBS frame lines: only when skipped frames rose during the session. */
export function obsLagLines(o: RecapObs): { kind: 'encode' | 'render'; percent: number }[] {
  const out: { kind: 'encode' | 'render'; percent: number }[] = []
  const enc = dropPercent(o.outputSkipped, o.outputTotal)
  if (o.outputSkipped > 0 && enc !== null) out.push({ kind: 'encode', percent: enc })
  const ren = dropPercent(o.renderSkipped, o.renderTotal)
  if (o.renderSkipped > 0 && ren !== null) out.push({ kind: 'render', percent: ren })
  return out
}

/** The rise of a counter between two samples; a counter that went down (OBS restarted, output restarted) counts from 0. */
export function counterRise(prev: number, next: number): number {
  return next >= prev ? next - prev : next
}

/** Accumulates the rises of the four frame counters between GetStats samples. */
export class FrameCounter {
  private last: ObsStats | null = null
  outputTotal = 0
  outputSkipped = 0
  renderTotal = 0
  renderSkipped = 0

  add(s: ObsStats): void {
    if (this.last) {
      this.outputTotal += counterRise(this.last.outputTotalFrames, s.outputTotalFrames)
      this.outputSkipped += counterRise(this.last.outputSkippedFrames, s.outputSkippedFrames)
      this.renderTotal += counterRise(this.last.renderTotalFrames, s.renderTotalFrames)
      this.renderSkipped += counterRise(this.last.renderSkippedFrames, s.renderSkippedFrames)
    }
    this.last = s
  }
}

/** Overlay percentages over a short window of samples (oldest first). */
export function recentDrops(samples: readonly ObsStats[]): { encode: number | null; render: number | null } {
  if (samples.length < 2) return { encode: null, render: null }
  const c = new FrameCounter()
  for (const s of samples) c.add(s)
  return { encode: dropPercent(c.outputSkipped, c.outputTotal) ?? 0, render: dropPercent(c.renderSkipped, c.renderTotal) ?? 0 }
}
