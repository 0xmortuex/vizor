/**
 * A fake OBS that speaks obs-websocket v5 at the message level: Hello with the SHA-256 challenge,
 * Identify, the requests Vizor sends, and the events it listens to. Safe mode connects to it through
 * `fakeSocketFactory` (nothing on the PC is reached); tests also put it behind a real WebSocket server.
 *
 * It keeps a list of the requests it received, so a test can check that Vizor only stopped what it
 * started.
 */
import { randomBytes } from 'node:crypto'
import type { SocketFactory } from './client'
import { CLOSE, OP, OUTPUT_STATE, REPLAY_BUFFER_KIND, STATUS, authString } from './protocol'

export interface FakeObsOptions {
  password?: string | null
  scenes?: string[]
  currentScene?: string
  /** The replay buffer is switched on in OBS › Settings › Output. */
  replayAvailable?: boolean
  replaySeconds?: number
  /** The replay buffer output's name: OBS translates it ("Replay Buffer" in English, "Tekrar Oynatma Arabelleği" in Turkish). */
  replayOutputName?: string
  /** obs-websocket version in Hello ("4.9.1" makes it act like an old server that sends no Hello). */
  websocketVersion?: string
  /** Share of frames the encoder / renderer skips at each GetStats (0..1). */
  encodeLag?: number
  renderLag?: number
  /** Where clips and recordings go (shown in paths only). */
  folder?: string
}

export interface FakeConnection {
  receive(text: string): void
  /** The client closed its side. */
  closed(): void
}

type Send = (text: string) => void
type Close = (code: number, reason: string) => void

interface Conn {
  send: Send
  close: Close
  identified: boolean
  challenge: { salt: string; challenge: string } | null
}

export class FakeObs {
  /** OBS is running (false: connections are refused). */
  running = true
  recording = false
  streaming = false // bridge
  recordPaused = false
  replayActive = false
  /** OBS writes the replay buffer's settings (max_time_sec) only when it starts it. */
  private replayConfigured = false
  scenes: string[]
  currentScene: string
  readonly requests: string[] = []
  private readonly conns = new Set<Conn>()
  private clipNo = 0
  private recNo = 0
  private recPath: string | null = null
  private frames = { renderTotal: 0, renderSkipped: 0, outputTotal: 0, outputSkipped: 0 }

  constructor(readonly opts: FakeObsOptions = {}) {
    this.scenes = opts.scenes ?? ['Desktop', 'Game', 'Starting soon', 'Be right back']
    this.currentScene = opts.currentScene ?? this.scenes[0] ?? 'Scene'
  }

  get connections(): number {
    return this.conns.size
  }

  private get folder(): string {
    return this.opts.folder ?? 'C:\\Users\\Player\\Videos'
  }

  /** A client connected: OBS sends Hello. */
  attach(send: Send, close: Close): FakeConnection {
    const conn: Conn = { send, close, identified: false, challenge: null }
    this.conns.add(conn)
    const version = this.opts.websocketVersion ?? '5.5.4'
    if (Number.parseInt(version, 10) >= 5) {
      const pw = this.opts.password ?? null
      conn.challenge = pw ? { salt: randomBytes(16).toString('base64'), challenge: randomBytes(16).toString('base64') } : null
      send(JSON.stringify({ op: OP.Hello, d: { obsStudioVersion: '31.0.0', obsWebSocketVersion: version, rpcVersion: 1, ...(conn.challenge ? { authentication: conn.challenge } : {}) } }))
    }
    return {
      receive: (text) => this.receive(conn, text),
      closed: () => {
        this.conns.delete(conn)
      }
    }
  }

  private emit(eventType: string, eventData: Record<string, unknown>): void {
    for (const c of this.conns) if (c.identified) c.send(JSON.stringify({ op: OP.Event, d: { eventType, eventIntent: 64, eventData } }))
  }

  private receive(conn: Conn, text: string): void {
    const msg = JSON.parse(text) as { op: number; d: Record<string, unknown> }
    if (msg.op === OP.Identify) {
      if (conn.identified) {
        this.drop(conn, CLOSE.AlreadyIdentified, 'You are already Identified with the obs-websocket server.')
        return
      }
      if (conn.challenge) {
        const want = authString(this.opts.password ?? '', conn.challenge.salt, conn.challenge.challenge)
        if (msg.d['authentication'] !== want) {
          this.drop(conn, CLOSE.AuthenticationFailed, 'Authentication failed.')
          return
        }
      }
      // obs-websocket speaks RPC version 1 only.
      if (msg.d['rpcVersion'] !== 1) {
        this.drop(conn, CLOSE.UnsupportedRpcVersion, `Requested RPC version ${String(msg.d['rpcVersion'])} is unsupported.`)
        return
      }
      conn.identified = true
      conn.send(JSON.stringify({ op: OP.Identified, d: { negotiatedRpcVersion: 1 } }))
      return
    }
    if (!conn.identified) {
      this.drop(conn, CLOSE.NotIdentified, 'You must send an Identify message first.')
      return
    }
    if (msg.op !== OP.Request) return
    const type = String(msg.d['requestType'])
    const id = String(msg.d['requestId'])
    const data = (msg.d['requestData'] as Record<string, unknown> | undefined) ?? {}
    this.requests.push(type)
    const ok = (responseData: Record<string, unknown> = {}): void =>
      conn.send(JSON.stringify({ op: OP.RequestResponse, d: { requestType: type, requestId: id, requestStatus: { result: true, code: STATUS.Success }, responseData } }))
    const no = (code: number, comment: string): void => conn.send(JSON.stringify({ op: OP.RequestResponse, d: { requestType: type, requestId: id, requestStatus: { result: false, code, comment } } }))
    const replayMissing = (): boolean => {
      if (this.opts.replayAvailable === false) {
        no(STATUS.InvalidResourceState, 'Replay buffer is not available.')
        return true
      }
      return false
    }
    switch (type) {
      case 'GetVersion':
        return ok({ obsVersion: '31.0.0', obsWebSocketVersion: this.opts.websocketVersion ?? '5.5.4', rpcVersion: 1, platform: 'windows' })
      case 'GetRecordStatus':
        return ok({ outputActive: this.recording, outputPaused: this.recordPaused, outputTimecode: '00:00:00.000', outputDuration: 0, outputBytes: 0 })
      case 'GetStreamStatus': // bridge
        return ok({ outputActive: this.streaming, outputReconnecting: false, outputTimecode: '00:00:00.000', outputDuration: 0, outputCongestion: 0, outputBytes: 0, outputSkippedFrames: 0, outputTotalFrames: 0 })
      case 'StartRecord':
        if (this.recording) return no(STATUS.OutputRunning, '')
        this.startRecording()
        return ok()
      case 'StopRecord': {
        if (!this.recording) return no(STATUS.OutputNotRunning, '')
        const outputPath = this.stopRecording()
        return ok({ outputPath })
      }
      case 'GetReplayBufferStatus':
        if (replayMissing()) return
        return ok({ outputActive: this.replayActive })
      case 'StartReplayBuffer':
        if (replayMissing()) return
        if (this.replayActive) return no(STATUS.OutputRunning, '')
        this.setReplay(true)
        return ok()
      case 'StopReplayBuffer':
        if (replayMissing()) return
        if (!this.replayActive) return no(STATUS.OutputNotRunning, '')
        this.setReplay(false)
        return ok()
      case 'SaveReplayBuffer':
        if (replayMissing()) return
        if (!this.replayActive) return no(STATUS.OutputNotRunning, '')
        ok()
        this.clipNo++
        this.emit('ReplayBufferSaved', { savedReplayPath: `${this.folder}\\Replay ${this.clipNo}.mkv` })
        return
      case 'GetOutputList':
        return ok({
          outputs: [
            { outputName: 'adv_file_output', outputKind: 'ffmpeg_muxer', outputActive: this.recording },
            ...(this.opts.replayAvailable === false ? [] : [{ outputName: this.replayName, outputKind: REPLAY_BUFFER_KIND, outputActive: this.replayActive }])
          ]
        })
      case 'GetOutputSettings': {
        const name = String(data['outputName'] ?? '')
        if (name === 'adv_file_output') return ok({ outputSettings: {} })
        if (this.opts.replayAvailable === false || name !== this.replayName) return no(STATUS.ResourceNotFound, `No output was found with the name \`${name}\`.`)
        // Only values set by OBS are returned (no defaults): empty until the replay buffer has started once.
        return ok({ outputSettings: this.replayConfigured ? { directory: this.folder, format: 'Replay %CCYY-%MM-%DD %hh-%mm-%ss', extension: 'mkv', allow_spaces: true, max_time_sec: this.opts.replaySeconds ?? 30, max_size_mb: 0 } : {} })
      }
      case 'GetSceneList':
        // OBS lists the scenes bottom-up: index 0 is the last scene of the Scenes dock.
        return ok({ currentProgramSceneName: this.currentScene, scenes: [...this.scenes].reverse().map((sceneName, i) => ({ sceneName, sceneIndex: i })) })
      case 'SetCurrentProgramScene': {
        const name = String(data['sceneName'] ?? '')
        if (!this.scenes.includes(name)) return no(STATUS.ResourceNotFound, `No source was found by the name of \`${name}\`.`)
        ok()
        this.setScene(name)
        return
      }
      case 'GetStats': {
        const f = this.frames
        f.renderTotal += 120
        f.renderSkipped += Math.round(120 * (this.opts.renderLag ?? 0))
        if (this.recording || this.replayActive) {
          f.outputTotal += 120
          f.outputSkipped += Math.round(120 * (this.opts.encodeLag ?? 0))
        }
        return ok({
          cpuUsage: 3.2,
          memoryUsage: 400,
          activeFps: 60,
          averageFrameRenderTime: 1.4,
          renderSkippedFrames: f.renderSkipped,
          renderTotalFrames: f.renderTotal,
          outputSkippedFrames: f.outputSkipped,
          outputTotalFrames: f.outputTotal
        })
      }
      default:
        return no(STATUS.UnknownRequestType, `Unknown request type ${type}`)
    }
  }

  private get replayName(): string {
    return this.opts.replayOutputName ?? 'Replay Buffer'
  }

  private drop(conn: Conn, code: number, reason: string): void {
    this.conns.delete(conn)
    conn.close(code, reason)
  }

  // ---- what the person does in OBS (tests) ----

  // Events as obs-websocket sends them: STARTING / STOPPING first, and outputActive is true only for
  // STARTED / RESUMED (a paused recording says outputActive: false).

  startRecording(): void {
    this.emit('RecordStateChanged', { outputActive: false, outputState: OUTPUT_STATE.Starting, outputPath: null })
    this.recording = true
    this.recPath = `${this.folder}\\Recording ${this.recNo + 1}.mkv`
    this.emit('RecordStateChanged', { outputActive: true, outputState: OUTPUT_STATE.Started, outputPath: this.recPath })
  }

  pauseRecording(): void {
    this.recordPaused = true
    this.emit('RecordStateChanged', { outputActive: false, outputState: OUTPUT_STATE.Paused, outputPath: null })
  }

  resumeRecording(): void {
    this.recordPaused = false
    this.emit('RecordStateChanged', { outputActive: true, outputState: OUTPUT_STATE.Resumed, outputPath: null })
  }

  stopRecording(): string {
    this.emit('RecordStateChanged', { outputActive: false, outputState: OUTPUT_STATE.Stopping, outputPath: null })
    this.recording = false
    this.recordPaused = false
    this.recNo++
    const outputPath = this.recPath ?? `${this.folder}\\Recording ${this.recNo}.mkv`
    this.recPath = null
    this.emit('RecordStateChanged', { outputActive: false, outputState: OUTPUT_STATE.Stopped, outputPath })
    return outputPath
  }

  // bridge: begin
  /** The person starts or stops streaming in OBS. */
  setStreaming(on: boolean): void {
    this.emit('StreamStateChanged', { outputActive: false, outputState: on ? OUTPUT_STATE.Starting : OUTPUT_STATE.Stopping })
    this.streaming = on
    this.emit('StreamStateChanged', { outputActive: on, outputState: on ? OUTPUT_STATE.Started : OUTPUT_STATE.Stopped })
  }
  // bridge: end

  setReplay(on: boolean): void {
    this.emit('ReplayBufferStateChanged', { outputActive: false, outputState: on ? OUTPUT_STATE.Starting : OUTPUT_STATE.Stopping })
    this.replayActive = on
    if (on) this.replayConfigured = true
    this.emit('ReplayBufferStateChanged', { outputActive: on, outputState: on ? OUTPUT_STATE.Started : OUTPUT_STATE.Stopped })
  }

  setScene(name: string): void {
    this.currentScene = name
    this.emit('CurrentProgramSceneChanged', { sceneName: name })
  }

  /** The person presses "Kick" in OBS's session list: 4011 SessionInvalidated. */
  kickAll(): void {
    for (const c of [...this.conns]) this.drop(c, CLOSE.SessionInvalidated, 'Your session has been invalidated.')
  }

  /** OBS quits: every connection closes, outputs stop. */
  quit(): void {
    this.emit('ExitStarted', {})
    for (const c of [...this.conns]) this.drop(c, 1001, 'OBS is shutting down')
    this.running = false
    this.recording = false
    this.streaming = false // bridge
    this.recordPaused = false
    this.replayActive = false
    this.replayConfigured = false
  }
}

/** Connect to a FakeObs in memory. Every callback is delivered later (never inside the call), like a socket. */
export function fakeSocketFactory(fake: FakeObs): SocketFactory {
  return (_url, h) => {
    let conn: FakeConnection | null = null
    let open = true
    const later = (fn: () => void): void => {
      setTimeout(fn, 0)
    }
    later(() => {
      if (!fake.running) {
        open = false
        h.error('connect ECONNREFUSED')
        h.close(1006, '')
        return
      }
      h.open()
      conn = fake.attach(
        (text) => later(() => open && h.message(text)),
        (code, reason) =>
          later(() => {
            if (!open) return
            open = false
            h.close(code, reason)
          })
      )
    })
    return {
      send: (text) => later(() => conn?.receive(text)),
      close: () => {
        if (!open) return
        conn?.closed()
        later(() => {
          if (!open) return
          open = false
          h.close(1000, '')
        })
      }
    }
  }
}
