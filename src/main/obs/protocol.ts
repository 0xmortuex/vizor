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

/** Event subscription bits: General (ExitStarted), Scenes, Outputs. */
export const EVENT_SUBS = {
  General: 1 << 0,
  Scenes: 1 << 2,
  Outputs: 1 << 6
} as const
export const OUR_EVENT_SUBS = EVENT_SUBS.General | EVENT_SUBS.Scenes | EVENT_SUBS.Outputs

/** WebSocket close codes obs-websocket uses. */
export const CLOSE = {
  NotIdentified: 4007,
  AlreadyIdentified: 4008,
  AuthenticationFailed: 4009,
  UnsupportedRpcVersion: 4010
} as const

/** Request status codes the client looks at. */
export const STATUS = {
  Success: 100,
  UnknownRequestType: 204,
  OutputRunning: 500,
  OutputNotRunning: 501,
  ResourceNotFound: 600,
  InvalidResourceState: 604
} as const

/**
 * The authentication string: base64(sha256(base64(sha256(password + salt)) + challenge)).
 * The password never leaves this function in any other form.
 */
export function authString(password: string, salt: string, challenge: string): string {
  const secret = createHash('sha256').update(password + salt).digest('base64')
  return createHash('sha256').update(secret + challenge).digest('base64')
}

export interface HelloData {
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
