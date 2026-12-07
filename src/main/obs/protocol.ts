/**
 * obs-websocket v5 wire protocol: the message shapes, the authentication string and the close codes.
 * Written here instead of pulling in a client library: the protocol is a handful of JSON messages,
 * and Node (and so Electron's main process) has a WebSocket client built in.
 *
 * Reference: obs-websocket's docs/generated/protocol.md (v5).
 */
import { createHash } from 'node:crypto'

/** Message op codes. */
export const OP = {
  Hello: 0,
  Identify: 1,
  Identified: 2,
  Reidentify: 3,
  Event: 5,
  Request: 6,
  RequestResponse: 7
} as const

/**
 * Event subscription bits (protocol.md › EventSubscription): General (ExitStarted), Scenes
 * (CurrentProgramSceneChanged, SceneListChanged), Outputs (RecordStateChanged, ReplayBufferStateChanged,
 * ReplayBufferSaved). None of the high-volume bits (1 << 16 and up) is asked for.
 */
export const EVENT_SUBS = {
  General: 1 << 0,
  Scenes: 1 << 2,
  Outputs: 1 << 6
} as const
export const OUR_EVENT_SUBS = EVENT_SUBS.General | EVENT_SUBS.Scenes | EVENT_SUBS.Outputs

/** WebSocket close codes obs-websocket uses (protocol.md › WebSocketCloseCode). */
export const CLOSE = {
  NotIdentified: 4007,
  AlreadyIdentified: 4008,
  AuthenticationFailed: 4009,
  UnsupportedRpcVersion: 4010,
  /** The person pressed "Kick" in OBS's session list: "you must not automatically reconnect". */
  SessionInvalidated: 4011
} as const

/** Request status codes the client looks at (protocol.md › RequestStatus). */
export const STATUS = {
  Success: 100,
  UnknownRequestType: 204,
  OutputRunning: 500,
  /** e.g. SaveReplayBuffer while the replay buffer is not running. */
  OutputNotRunning: 501,
  ResourceNotFound: 600,
  /** The replay buffer requests answer this with "Replay buffer is not available." when it is switched off in OBS. */
  InvalidResourceState: 604
} as const

/** `outputState` in RecordStateChanged / ReplayBufferStateChanged (protocol.md › ObsOutputState). */
export const OUTPUT_STATE = {
  Starting: 'OBS_WEBSOCKET_OUTPUT_STARTING',
  Started: 'OBS_WEBSOCKET_OUTPUT_STARTED',
  Stopping: 'OBS_WEBSOCKET_OUTPUT_STOPPING',
  Stopped: 'OBS_WEBSOCKET_OUTPUT_STOPPED',
  Paused: 'OBS_WEBSOCKET_OUTPUT_PAUSED',
  Resumed: 'OBS_WEBSOCKET_OUTPUT_RESUMED'
} as const

/**
 * Whether an output runs after a state event, or null when the event does not settle it (starting,
 * stopping, unknown). Read from `outputState`, not `outputActive`: obs-websocket sends
 * `outputActive: false` for a paused recording, which is still recording.
 */
export function outputRunsAfter(outputState: unknown): boolean | null {
  switch (outputState) {
    case OUTPUT_STATE.Started:
    case OUTPUT_STATE.Resumed:
    case OUTPUT_STATE.Paused:
      return true
    case OUTPUT_STATE.Stopped:
      return false
    default:
      return null
  }
}

/** The replay buffer output's kind in GetOutputList (its name is translated with OBS's language). */
export const REPLAY_BUFFER_KIND = 'replay_buffer'

/**
 * The authentication string: base64(sha256(base64(sha256(password + salt)) + challenge)).
 * The password never leaves this function in any other form.
 */
export function authString(password: string, salt: string, challenge: string): string {
  const secret = createHash('sha256').update(password + salt).digest('base64')
  return createHash('sha256').update(secret + challenge).digest('base64')
}

export interface HelloData {
  /** Sent by newer obs-websocket versions only. */
  obsStudioVersion?: string
  obsWebSocketVersion: string
  rpcVersion: number
  authentication?: { challenge: string; salt: string }
}

export interface Message {
  op: number
  d: Record<string, unknown>
}

/** Parse one text frame; null when it is not an obs-websocket message. */
export function parseMessage(text: string): Message | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const { op, d } = raw as { op?: unknown; d?: unknown }
  if (typeof op !== 'number' || typeof d !== 'object' || d === null) return null
  return { op, d: d as Record<string, unknown> }
}

/** The major version of "5.5.2" (NaN when it cannot be read). */
export function majorOf(version: string): number {
  return Number.parseInt(version.split('.')[0] ?? '', 10)
}
