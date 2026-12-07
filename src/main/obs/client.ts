/**
 * One connection to obs-websocket v5: Hello -> Identify (with the SHA-256 challenge when OBS asks for a
 * password) -> Identified, then requests and events. The socket is behind `SocketFactory`, so tests and
 * safe mode use the fake OBS (./fake.ts) and the app uses Node's built-in WebSocket.
 *
 * Every failure is an `ObsError` with a fixed code (src/shared/obs.ts); the service turns it into words.
 */
import type { ObsErrorCode } from '../../shared/obs'
import { CLOSE, OP, OUR_EVENT_SUBS, authString, majorOf, parseMessage, type HelloData } from './protocol'
import { OBS_RPC_VERSION } from '../../shared/obs'

export class ObsError extends Error {
  override name = 'ObsError'
  constructor(
    readonly code: ObsErrorCode,
    readonly detail: string
  ) {
    super(detail)
  }
}

/** OBS answered a request with a failure (its status code and comment). */
export class ObsRequestError extends Error {
  override name = 'ObsRequestError'
  constructor(
    readonly requestType: string,
    readonly status: number,
    readonly comment: string
  ) {
    super(`${requestType} failed (${status})${comment ? `: ${comment}` : ''}`)
  }
}

export interface SocketHandlers {
  open: () => void
  message: (text: string) => void
  error: (message: string) => void
  close: (code: number, reason: string) => void
}

export interface ObsSocket {
  send(text: string): void
  close(): void
}

export type SocketFactory = (url: string, h: SocketHandlers) => ObsSocket

/** Node's (and Electron main's) built-in WebSocket client. */
export const webSocketFactory: SocketFactory = (url, h) => {
  const WS = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket
  if (WS === undefined) throw new ObsError('other', 'This runtime has no built-in WebSocket client.')
  const ws = new WS(url, ['obswebsocket.json'])
  ws.addEventListener('open', () => h.open())
  ws.addEventListener('message', (e: MessageEvent) => h.message(typeof e.data === 'string' ? e.data : ''))
  ws.addEventListener('error', (e: Event) => h.error((e as Event & { message?: string }).message ?? 'socket error'))
  ws.addEventListener('close', (e: CloseEvent) => h.close(e.code, e.reason))
  return { send: (text) => ws.send(text), close: () => ws.close() }
}

export interface ObsConnectOptions {
  url: string
  password: string | null
  factory: SocketFactory
  /** Wait for Hello/Identified (default 5 s). */
  timeoutMs?: number
  /** Wait for one request's answer (default 5 s). */
  requestTimeoutMs?: number
  onEvent: (type: string, data: Record<string, unknown>) => void
  /** The connection closed after it was identified (not called for a failed connect). */
  onClose: (code: number, reason: string) => void
}

export interface ObsHello {
  websocketVersion: string
  rpcVersion: number
  authenticated: boolean
}

interface Pending {
  type: string
  resolve: (data: Record<string, unknown>) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class ObsClient {
  private readonly pending = new Map<string, Pending>()
  private nextId = 1
  private closed = false

  private constructor(
    private readonly socket: ObsSocket,
    readonly hello: ObsHello,
    private readonly requestTimeoutMs: number
  ) {}

  /** Open, identify, and resolve when OBS says Identified. Rejects with an ObsError. */
  static connect(o: ObsConnectOptions): Promise<ObsClient> {
    return new Promise<ObsClient>((resolve, reject) => {
      let opened = false
      let hello: HelloData | null = null
      let done = false
      let client: ObsClient | null = null
      let lastError = ''
      let socket: ObsSocket | null = null
      const fail = (err: ObsError): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        try {
          socket?.close()
        } catch (closeErr) {
          // The socket is already gone; the connect error below is what the person needs.
          lastError = `${lastError} (close: ${(closeErr as Error).message})`
        }
        reject(err)
      }
      const timer = setTimeout(() => {
        if (!opened) fail(new ObsError('timeout', `No answer from ${o.url} within ${o.timeoutMs ?? 5000} ms.`))
        // Connected but no Hello: obs-websocket 4.x (OBS 27 and older) waits for the client to speak first.
        else if (hello === null) fail(new ObsError('too-old', 'The server accepted the connection but sent no Hello (obs-websocket 4.x?).'))
        else fail(new ObsError('timeout', 'OBS did not confirm the identification in time.'))
      }, o.timeoutMs ?? 5000)
      const handlers: SocketHandlers = {
        open: () => {
          opened = true
        },
        error: (message) => {
          lastError = message
        },
        message: (text) => {
          const msg = parseMessage(text)
          if (msg === null) {
            if (!done) fail(new ObsError('too-old', 'The server sent something that is not an obs-websocket v5 message.'))
            return
          }
          if (client) {
            client.receive(msg.op, msg.d, o.onEvent)
            return
          }
          if (msg.op === OP.Hello) {
            hello = msg.d as unknown as HelloData
            const major = majorOf(String(hello.obsWebSocketVersion ?? ''))
            if (!(major >= 5) || typeof hello.rpcVersion !== 'number' || hello.rpcVersion < OBS_RPC_VERSION) {
              fail(new ObsError('too-old', `obs-websocket ${String(hello.obsWebSocketVersion)} (rpc ${String(hello.rpcVersion)}); Vizor needs 5.0 or newer.`))
              return
            }
            const d: Record<string, unknown> = { rpcVersion: OBS_RPC_VERSION, eventSubscriptions: OUR_EVENT_SUBS }
            if (hello.authentication) {
              if (o.password === null || o.password === '') {
                fail(new ObsError('auth-needed', 'OBS asks for a password and none is saved.'))
                return
              }
              d['authentication'] = authString(o.password, hello.authentication.salt, hello.authentication.challenge)
            }
            socket?.send(JSON.stringify({ op: OP.Identify, d }))
            return
          }
          if (msg.op === OP.Identified && hello !== null) {
            done = true
            clearTimeout(timer)
            if (socket === null) return
            client = new ObsClient(socket, { websocketVersion: String(hello.obsWebSocketVersion), rpcVersion: Number(msg.d['negotiatedRpcVersion'] ?? OBS_RPC_VERSION), authenticated: hello.authentication !== undefined }, o.requestTimeoutMs ?? 5000)
            resolve(client)
          }
        },
        close: (code, reason) => {
          if (client) {
            client.lost(code, reason)
            o.onClose(code, reason)
            return
          }
          if (code === CLOSE.AuthenticationFailed) fail(new ObsError('auth-failed', reason || 'Authentication failed.'))
          else if (code === CLOSE.UnsupportedRpcVersion) fail(new ObsError('too-old', reason || 'Unsupported RPC version.'))
          else if (!opened) fail(new ObsError('refused', lastError || `Connection to ${o.url} failed (code ${code}).`))
          else fail(new ObsError('closed', `OBS closed the connection (code ${code}${reason ? `, ${reason}` : ''}).`))
        }
      }
      try {
        socket = o.factory(o.url, handlers)
      } catch (err) {
        done = true
        clearTimeout(timer)
        reject(err instanceof ObsError ? err : new ObsError('other', (err as Error).message))
      }
    })
  }

  get isOpen(): boolean {
    return !this.closed
  }

  /** Send a request and wait for its answer. Raises ObsRequestError when OBS says it failed. */
  request(type: string, data?: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new ObsError('closed', 'The OBS connection is closed.'))
    const id = String(this.nextId++)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new ObsError('timeout', `OBS did not answer ${type} in time.`))
      }, this.requestTimeoutMs)
      this.pending.set(id, { type, resolve, reject, timer })
      this.socket.send(JSON.stringify({ op: OP.Request, d: { requestType: type, requestId: id, ...(data ? { requestData: data } : {}) } }))
    })
  }

  close(): void {
    if (this.closed) return
    this.lost(1000, 'closed by Vizor')
    this.socket.close()
  }

  private receive(op: number, d: Record<string, unknown>, onEvent: ObsConnectOptions['onEvent']): void {
    if (op === OP.Event) {
      onEvent(String(d['eventType'] ?? ''), (d['eventData'] as Record<string, unknown> | undefined) ?? {})
      return
    }
    if (op !== OP.RequestResponse) return
    const id = String(d['requestId'] ?? '')
    const p = this.pending.get(id)
    if (!p) return
    this.pending.delete(id)
    clearTimeout(p.timer)
    const status = (d['requestStatus'] ?? {}) as { result?: boolean; code?: number; comment?: string }
    if (status.result === true) p.resolve((d['responseData'] as Record<string, unknown> | undefined) ?? {})
    else p.reject(new ObsRequestError(p.type, Number(status.code ?? 0), String(status.comment ?? '')))
  }

  private lost(code: number, reason: string): void {
    if (this.closed) return
    this.closed = true
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new ObsError('closed', `The OBS connection closed (code ${code}${reason ? `, ${reason}` : ''}).`))
    }
    this.pending.clear()
  }
}
