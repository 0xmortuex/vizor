/**
 * OBS integration (Settings › OBS): keeps obs.json and the encrypted password, the connection to
 * obs-websocket (reconnecting while "connect" is on), the clip hotkey, the overlay's REC dot and the
 * per-game profile step (start recording / the replay buffer, switch scene, and put back only what
 * Vizor started).
 *
 * Vizor never changes OBS's own settings and never stops an output it did not start.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  OBS_FILE,
  OBS_FILE_VERSION,
  createDefaultObsFile,
  obsFileSchema,
  obsNowCode,
  obsPatchSchema,
  recentDrops,
  type ObsConnState,
  type ObsFile,
  type ObsOverlay,
  type ObsPatch,
  type ObsProblem,
  type ObsState,
  type ObsStats,
  type ObsToken,
  type ProfileObs,
  type RecapObs
} from '../../shared/obs'
import type { AppHotkey } from '../../shared/sound-hotkeys'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { checkAssignmentKey } from '../voice/key-check'
import { t } from '../i18n'
import { ObsClient, ObsError, ObsRequestError, type SocketFactory } from './client'
import { CLOSE, REPLAY_BUFFER_KIND, STATUS, outputRunsAfter } from './protocol'
import type { ObsSessionTracker } from './session-tracker'

export const OBS_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

export const OBS_SPEC: VersionedFileSpec<ObsFile> = {
  label: OBS_FILE,
  version: OBS_FILE_VERSION,
  schema: obsFileSchema,
  migrations: OBS_MIGRATIONS,
  createDefault: createDefaultObsFile
}

// ---- the password ------------------------------------------------------------------------------

/** Where the password lives. Never logged, never in obs.json, never in a backup. */
export interface SecretStore {
  /** Windows can encrypt (DPAPI). */
  available(): boolean
  has(): boolean
  /** The password, or null when none is saved. Raises ObsError('secret') when it cannot be decrypted. */
  read(): string | null
  /** Save (encrypted) or remove (null). */
  write(password: string | null): void
}

/** Electron's safeStorage: encryptString / decryptString use DPAPI on Windows. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
}

export function dpapiSecretStore(filePath: string, ss: SafeStorageLike): SecretStore {
  return {
    available: () => ss.isEncryptionAvailable(),
    has: () => fs.existsSync(filePath),
    read: () => {
      if (!fs.existsSync(filePath)) return null
      const buf = fs.readFileSync(filePath)
      try {
        return ss.decryptString(buf)
      } catch (err) {
        throw new ObsError('secret', (err as Error).message)
      }
    },
    write: (password) => {
      if (password === null) {
        fs.rmSync(filePath, { force: true })
        return
      }
      if (!ss.isEncryptionAvailable()) throw new Error(t('obs.err.noEncryption'))
      const enc = ss.encryptString(password)
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      const tmp = `${filePath}.${process.pid}.tmp`
      fs.writeFileSync(tmp, enc)
      fs.renameSync(tmp, filePath)
    }
  }
}

/** Safe mode and tests: the password is kept in memory only. */
export function memorySecretStore(initial: string | null = null): SecretStore {
  let pw = initial
  return {
    available: () => true,
    has: () => pw !== null,
    read: () => pw,
    write: (p) => {
      pw = p
    }
  }
}

// ---- the service -------------------------------------------------------------------------------

export interface ObsServiceDeps {
  filePath: string
  safeMode: boolean
  /** Safe mode's fake OBS answers (shown on the card). */
  fake: boolean
  secrets: SecretStore
  factory: SocketFactory
  /** Whether obs64.exe runs (null = could not be checked). Read-only. */
  isObsRunning: () => Promise<boolean | null>
  registrar: { register(accelerator: string, callback: () => void): boolean; unregister(accelerator: string): void }
  /** A reason no hotkey is registered (safe mode), or null. */
  hotkeysOff: string | null
  others: () => AppHotkey[]
  tracker: ObsSessionTracker
  push: (s: ObsState) => void
  overlay: (o: ObsOverlay | null) => void
  /** A failure the person did not ask for on the page (the clip hotkey in a game): a toast. */
  reportError: (message: string) => void
  log: (line: string) => void
  /** Wait between reconnect tries (ms); the last one repeats. */
  reconnectDelaysMs?: readonly number[]
  pollMs?: number
  connectTimeoutMs?: number
}

const DEFAULT_DELAYS = [2000, 5000, 10000, 30000] as const
/** Samples the overlay's percentages are taken over. */
const RECENT = 6
/** Connection problems worth trying again for (OBS may simply not be started yet). */
const RETRYABLE: ReadonlySet<ObsProblem['code']> = new Set(['not-running', 'ws-off', 'refused', 'timeout', 'closed'])

/** A failure in words for the person. */
export function obsErrorWords(err: unknown, where: { host: string; port: number }): string {
  // obscheck: the replay buffer requests' documented failures, in words.
  if (err instanceof ObsRequestError && err.requestType.endsWith('ReplayBuffer')) {
    if (err.status === STATUS.InvalidResourceState) return t('obs.err.replayUnavailable')
    if (err.status === STATUS.OutputNotRunning) return t('obs.err.replayOff')
  }
  if (err instanceof ObsError) return t(`obs.err.${err.code}`, { host: where.host, port: where.port, detail: err.detail })
  if (err instanceof ObsRequestError) return t('obs.err.request', { request: err.requestType, comment: err.comment || String(err.status) })
  return err instanceof Error ? err.message : String(err)
}

export class ObsService {
  private readonly store: VersionedStore<ObsFile>
  private client: ObsClient | null = null
  private connecting: Promise<ObsClient> | null = null
  private conn: ObsConnState = 'off'
  private problem: ObsProblem | null = null
  private obsVersion: string | null = null
  private websocketVersion: string | null = null
  private recording = false
  private streaming = false // bridge: OBS is streaming (the Vex link's "streamer")
  private replayBuffer: boolean | null = null
  private replaySeconds: number | null = null
  private scenes: string[] = []
  private currentScene: string | null = null
  private stats: ObsStats | null = null
  private recent: ObsStats[] = []
  private lastClip: string | null = null
  private hotkeyProblem: string | null = null
  private registeredKey: string | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTry = 0
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private polling = false
  private stopped = false

  constructor(private readonly d: ObsServiceDeps) {
    this.store = VersionedStore.open(d.filePath, OBS_SPEC)
  }

  // ---- reading --------------------------------------------------------------------------------

  state(): ObsState {
    let passwordSaved = false
    try {
      passwordSaved = this.d.secrets.has()
    } catch (err) {
      this.d.log(`obs: the password file could not be checked: ${(err as Error).message}`)
    }
    return {
      file: this.store.get(),
      loadError: this.store.loadError,
      passwordSaved,
      encryptionAvailable: this.d.secrets.available(),
      conn: this.conn,
      problem: this.problem,
      obsVersion: this.obsVersion,
      websocketVersion: this.websocketVersion,
      recording: this.recording,
      replayBuffer: this.replayBuffer,
      replaySeconds: this.replaySeconds,
      scenes: this.scenes,
      currentScene: this.currentScene,
      stats: this.stats,
      hotkeyProblem: this.hotkeyProblem,
      lastClip: this.lastClip,
      safeMode: this.d.safeMode,
      fake: this.d.fake
    }
  }

  private changed(): ObsState {
    const s = this.state()
    this.d.push(s)
    this.d.overlay(this.overlayPayload())
    return s
  }

  private where(): { host: string; port: number } {
    const f = this.store.get()
    return { host: f.host, port: f.port }
  }

  words(err: unknown): string {
    return obsErrorWords(err, this.where())
  }

  // bridge: begin
  /** Recording and streaming as OBS last said, while connected (the Vex link reads it once a second; nothing is asked of OBS). */
  outputsNow(): { recording: boolean; streaming: boolean } {
    const on = this.conn === 'connected'
    return { recording: on && this.recording, streaming: on && this.streaming }
  }
  // bridge: end

  overlayPayload(): ObsOverlay | null {
    if (!this.store.get().overlay || this.conn !== 'connected') return null
    const r = recentDrops(this.recent)
    return { recording: this.recording, replayBuffer: this.replayBuffer === true, encodeDropPercent: r.encode, renderDropPercent: r.render }
  }

  // ---- settings -------------------------------------------------------------------------------

  /** Connect at start when it was on, and register the clip key. */
  start(): void {
    this.applyHotkey()
    if (this.store.get().autoConnect && !this.store.loadError) this.background()
  }

  update(patch: ObsPatch): ObsState {
    if (this.store.loadError) throw new Error(t('obs.err.broken', { error: this.store.loadError }))
    const p = obsPatchSchema.parse(patch)
    const before = this.store.get()
    this.store.update((f) => ({ ...f, ...p }))
    const after = this.store.get()
    if ((before.host !== after.host || before.port !== after.port) && (this.client || this.connecting)) {
      this.drop()
      if (after.autoConnect) this.background()
    }
    return this.changed()
  }

  /** Save the password encrypted (null removes it). Never logged. */
  async setPassword(password: string | null): Promise<ObsState> {
    if (password !== null && password.length > 256) throw new Error(t('obs.err.passwordLong'))
    if (password !== null && !this.d.secrets.available()) throw new Error(t('obs.err.noEncryption'))
    this.d.secrets.write(password === '' ? null : password)
    this.d.log(password === null || password === '' ? 'obs: password removed' : 'obs: password saved (encrypted)')
    if (this.problem?.code === 'auth-failed' || this.problem?.code === 'auth-needed' || this.problem?.code === 'secret') this.problem = null
    if (this.store.get().autoConnect && !this.client) this.background()
    return this.changed()
  }

  /** Connect now and keep connecting when OBS comes back. Raises with the reason. */
  async connect(): Promise<ObsState> {
    if (this.store.loadError) throw new Error(t('obs.err.broken', { error: this.store.loadError }))
    if (!this.store.get().autoConnect) this.store.update((f) => ({ ...f, autoConnect: true }))
    this.stopped = false
    try {
      await this.ensureConnected()
    } catch (err) {
      this.retryLater()
      throw new Error(this.words(err), { cause: err })
    }
    return this.changed()
  }

  disconnect(): ObsState {
    if (this.store.get().autoConnect) this.store.update((f) => ({ ...f, autoConnect: false }))
    this.drop()
    this.conn = 'off'
    this.problem = null
    return this.changed()
  }

  resetBroken(): ObsState {
    this.store.resetBroken()
    this.applyHotkey()
    return this.changed()
  }

  /** Quit: close the connection, unregister the key. Outputs are left as they are (OBS keeps running). */
  shutdown(): void {
    this.stopped = true
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
    this.drop()
  }

  // ---- the connection ---------------------------------------------------------------------------

  private url(): string {
    const { host, port } = this.where()
    const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
    return `ws://${h}:${port}`
  }

  /** The open connection, opening it when needed. Raises an ObsError (or the password's). */
  ensureConnected(): Promise<ObsClient> {
    if (this.client?.isOpen) return Promise.resolve(this.client)
    if (this.connecting) return this.connecting
    const run = this.open()
    this.connecting = run
    const clear = (): void => {
      if (this.connecting === run) this.connecting = null
    }
    run.then(clear, clear)
    return run
  }

  private async open(): Promise<ObsClient> {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.conn = 'connecting'
    this.changed()
    let client: ObsClient
    try {
      const password = this.d.secrets.read()
      client = await ObsClient.connect({
        url: this.url(),
        password,
        factory: this.d.factory,
        timeoutMs: this.d.connectTimeoutMs,
        onEvent: (type, data) => this.onEvent(type, data),
        onClose: (code, reason) => this.onLost(client, code, reason)
      })
    } catch (err) {
      const e = await this.classify(err)
      this.conn = 'error'
      this.problem = { code: e.code, detail: e.detail }
      this.d.log(`obs: connect to ${this.url()} failed: ${e.code}: ${e.detail}`)
      this.changed()
      throw e
    }
    this.client = client
    this.reconnectTry = 0
    try {
      await this.refresh(client)
    } catch (err) {
      this.d.log(`obs: reading OBS's state failed: ${(err as Error).message}`)
      this.drop()
      this.conn = 'error'
      this.problem = { code: err instanceof ObsError ? err.code : 'other', detail: (err as Error).message }
      this.changed()
      throw err
    }
    this.conn = 'connected'
    this.problem = null
    this.d.tracker.connected()
    this.startPolling()
    this.d.log(`obs: connected to OBS ${this.obsVersion ?? '?'} (obs-websocket ${client.hello.websocketVersion}${client.hello.authenticated ? ', with password' : ''})`)
    this.changed()
    return client
  }

  /** "Refused" is split by whether obs64.exe runs: OBS closed, or its WebSocket server off. */
  private async classify(err: unknown): Promise<ObsError> {
    const e = err instanceof ObsError ? err : new ObsError('other', err instanceof Error ? err.message : String(err))
    if (e.code !== 'refused') return e
    let running: boolean | null
    try {
      running = await this.d.isObsRunning()
    } catch (checkErr) {
      this.d.log(`obs: whether OBS runs could not be checked: ${(checkErr as Error).message}`)
      running = null
    }
    if (running === false) return new ObsError('not-running', e.detail)
    if (running === true) return new ObsError('ws-off', e.detail)
    return e
  }

  private async refresh(c: ObsClient): Promise<void> {
    const v = await c.request('GetVersion')
    this.obsVersion = typeof v['obsVersion'] === 'string' ? v['obsVersion'] : null
    this.websocketVersion = typeof v['obsWebSocketVersion'] === 'string' ? v['obsWebSocketVersion'] : c.hello.websocketVersion
    await this.refreshOutputs(c)
    await this.refreshScenes(c)
    await this.readReplaySeconds(c)
  }

  /**
   * The replay buffer's length. OBS names its replay buffer output in its own language ("Replay Buffer",
   * "Tekrar Oynatma Arabelleği", ...), so it is found by its kind in GetOutputList. OBS writes
   * `max_time_sec` into the output's settings only when the replay buffer starts, so before its first
   * start in this OBS session the length is unknown and the card says it is set in OBS.
   */
  private async readReplaySeconds(c: ObsClient): Promise<void> {
    const list = await c.request('GetOutputList')
    const outputs = Array.isArray(list['outputs']) ? (list['outputs'] as { outputName?: unknown; outputKind?: unknown }[]) : []
    const rb = outputs.find((o) => o.outputKind === REPLAY_BUFFER_KIND && typeof o.outputName === 'string')
    if (rb === undefined) {
      this.replaySeconds = null
      return
    }
    const o = await c.request('GetOutputSettings', { outputName: rb.outputName })
    const sec = (o['outputSettings'] as Record<string, unknown> | undefined)?.['max_time_sec']
    this.replaySeconds = typeof sec === 'number' && sec > 0 ? sec : null
  }

  private async refreshOutputs(c: ObsClient): Promise<void> {
    const r = await c.request('GetRecordStatus')
    this.recording = r['outputActive'] === true
    this.streaming = (await c.request('GetStreamStatus'))['outputActive'] === true // bridge
    try {
      const b = await c.request('GetReplayBufferStatus')
      this.replayBuffer = b['outputActive'] === true
    } catch (err) {
      // obs-websocket answers 604 InvalidResourceState ("Replay buffer is not available.") when the
      // replay buffer is switched off in OBS › Settings › Output: shown as "not available". Any other failure is raised.
      if (!(err instanceof ObsRequestError) || err.status !== STATUS.InvalidResourceState) throw err
      this.replayBuffer = null
    }
  }

  private async refreshScenes(c: ObsClient): Promise<void> {
    const s = await c.request('GetSceneList')
    const list = Array.isArray(s['scenes']) ? (s['scenes'] as { sceneName?: unknown; sceneIndex?: unknown }[]) : []
    // OBS lists the scenes bottom-up; show them in the order of OBS's Scenes dock.
    this.scenes = [...list]
      .sort((a, b) => Number(b.sceneIndex ?? 0) - Number(a.sceneIndex ?? 0))
      .map((x) => String(x.sceneName ?? ''))
      .filter((n) => n !== '')
    this.currentScene = typeof s['currentProgramSceneName'] === 'string' ? s['currentProgramSceneName'] : null
  }

  /** Read the scene list again (the profile's scene picker). */
  async loadScenes(): Promise<ObsState> {
    const c = await this.ensureConnected().catch((err: unknown) => {
      throw new Error(this.words(err), { cause: err })
    })
    await this.refreshScenes(c)
    return this.changed()
  }

  private onEvent(type: string, data: Record<string, unknown>): void {
    switch (type) {
      case 'RecordStateChanged': {
        // outputState, not outputActive: a paused recording has outputActive false but still records.
        const runs = outputRunsAfter(data['outputState'])
        if (runs === null) return
        this.recording = runs
        break
      }
      // bridge: begin
      case 'StreamStateChanged': {
        const runs = outputRunsAfter(data['outputState'])
        if (runs === null) return
        this.streaming = runs
        break
      }
      // bridge: end
      case 'ReplayBufferStateChanged': {
        const runs = outputRunsAfter(data['outputState'])
        if (runs === null) return
        this.replayBuffer = runs
        // OBS has just written the length into the replay buffer's settings.
        const c = this.client
        if (runs && c) {
          this.readReplaySeconds(c).then(
            () => this.changed(),
            (err: unknown) => this.d.log(`obs: the replay buffer's length could not be read: ${(err as Error).message}`)
          )
        }
        break
      }
      case 'ReplayBufferSaved': {
        const p = data['savedReplayPath']
        if (typeof p === 'string' && p !== '') {
          this.lastClip = p
          this.d.tracker.clip(p)
          this.d.log(`obs: clip saved: ${p}`)
        }
        break
      }
      case 'CurrentProgramSceneChanged':
        if (typeof data['sceneName'] === 'string') this.currentScene = data['sceneName']
        break
      case 'SceneListChanged':
        if (Array.isArray(data['scenes'])) {
          const list = data['scenes'] as { sceneName?: unknown; sceneIndex?: unknown }[]
          this.scenes = [...list].sort((a, b) => Number(b.sceneIndex ?? 0) - Number(a.sceneIndex ?? 0)).map((x) => String(x.sceneName ?? '')).filter((n) => n !== '')
        }
        break
      default:
        return
    }
    this.changed()
  }

  private onLost(client: ObsClient, code: number, reason: string): void {
    if (this.client !== client) return // a connection Vizor closed itself
    this.client = null
    this.stopPolling()
    this.d.tracker.disconnected()
    this.conn = 'error'
    // 4011 SessionInvalidated is OBS's "Kick": the protocol says not to reconnect automatically ("kicked" is not retried).
    this.problem = { code: code === CLOSE.SessionInvalidated ? 'kicked' : 'closed', detail: `code ${code}${reason ? `, ${reason}` : ''}` }
    this.recent = []
    this.d.log(`obs: connection lost (${this.problem.detail})`)
    this.changed()
    this.retryLater()
  }

  /** Try again later while "connect" is on and the last problem may go away by itself. */
  private retryLater(): void {
    if (this.stopped || !this.store.get().autoConnect || this.reconnectTimer || this.client) return
    if (this.problem && !RETRYABLE.has(this.problem.code)) return
    const delays = this.d.reconnectDelaysMs ?? DEFAULT_DELAYS
    const wait = delays[Math.min(this.reconnectTry, delays.length - 1)] ?? 30000
    this.reconnectTry++
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.background()
    }, wait)
  }

  /** Connect without anyone waiting: a failure is on the card and in the log, and is tried again. */
  private background(): void {
    this.ensureConnected().then(
      () => undefined,
      () => this.retryLater()
    )
  }

  /** Close the connection Vizor holds (it does not count as lost). */
  private drop(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.stopPolling()
    const c = this.client
    this.client = null
    this.recent = []
    if (c) {
      this.d.tracker.disconnected()
      c.close()
    }
  }

  // ---- stats ------------------------------------------------------------------------------------

  private startPolling(): void {
    this.stopPolling()
    this.pollTimer = setInterval(() => void this.poll(), this.d.pollMs ?? 2000)
  }

  private stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.pollTimer = null
  }

  /** One GetStats while a game runs or the overlay shows OBS. A failure is logged; the connection's loss is handled by onLost. */
  async poll(): Promise<void> {
    const c = this.client
    if (!c || this.polling || (!this.store.get().overlay && !this.d.tracker.active)) return
    this.polling = true
    try {
      const r = await c.request('GetStats')
      const s: ObsStats = {
        activeFps: Number(r['activeFps'] ?? 0),
        renderSkippedFrames: Number(r['renderSkippedFrames'] ?? 0),
        renderTotalFrames: Number(r['renderTotalFrames'] ?? 0),
        outputSkippedFrames: Number(r['outputSkippedFrames'] ?? 0),
        outputTotalFrames: Number(r['outputTotalFrames'] ?? 0)
      }
      this.stats = s
      this.recent = [...this.recent, s].slice(-RECENT)
      this.d.tracker.stats(s)
      this.d.overlay(this.overlayPayload())
    } catch (err) {
      this.d.log(`obs: GetStats failed: ${(err as Error).message}`)
    } finally {
      this.polling = false
    }
  }

  // ---- games and the recap -----------------------------------------------------------------------

  /** A game's session started: its clips and frame counters are collected from now on. */
  gameStarted(gameId: string): void {
    this.d.tracker.start(gameId, this.conn === 'connected')
  }

  /** The session ended: what OBS did during it, for the recap. */
  take(gameId: string): RecapObs | null {
    return this.d.tracker.take(gameId)
  }

  // ---- the clip hotkey ----------------------------------------------------------------------------

  /** "Save the last N seconds": OBS's replay buffer must be running. Raises with the reason. */
  async saveClip(): Promise<void> {
    const c = await this.ensureConnected().catch((err: unknown) => {
      throw new Error(this.words(err), { cause: err })
    })
    await this.refreshOutputs(c)
    if (this.replayBuffer === null) throw new Error(t('obs.err.replayUnavailable'))
    if (!this.replayBuffer) throw new Error(t('obs.err.replayOff'))
    try {
      await c.request('SaveReplayBuffer')
    } catch (err) {
      // 604: switched off in OBS since the status was read; 501: stopped in between.
      throw new Error(this.words(err), { cause: err })
    }
    this.d.log('obs: clip requested')
  }

  noClipsText(): string {
    return t('obs.err.noClips')
  }

  ownHotkeysNamed(): AppHotkey[] {
    const k = this.store.get().clipHotkey
    return k === null ? [] : [{ name: t('obs.clip.hotkeyName'), accelerator: k }]
  }

  setHotkey(accelerator: string | null): ObsState {
    if (this.store.loadError) throw new Error(t('obs.err.broken', { error: this.store.loadError }))
    if (accelerator !== null) {
      const reason = checkAssignmentKey(accelerator, this.d.others())
      if (reason) throw new Error(reason)
    }
    this.store.update((f) => ({ ...f, clipHotkey: accelerator }))
    this.applyHotkey()
    return this.changed()
  }

  /** Register the key again. Call after anything that clears every global shortcut. */
  applyHotkey(): void {
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
    this.hotkeyProblem = null
    const key = this.store.get().clipHotkey
    if (key === null) return
    if (this.d.hotkeysOff !== null) {
      this.hotkeyProblem = this.d.hotkeysOff
      return
    }
    const clash = checkAssignmentKey(key, this.d.others())
    if (clash) {
      this.hotkeyProblem = clash
      return
    }
    if (this.d.registrar.register(key, () => this.pressed())) this.registeredKey = key
    else this.hotkeyProblem = t('obs.err.keyTaken', { key })
  }

  /** The key was pressed (in a game): a failure becomes a toast, since no page is watching. */
  pressed(): void {
    this.saveClip().catch((err: unknown) => {
      const message = t('obs.err.clipFailed', { error: (err as Error).message })
      this.d.log(`obs: ${message}`)
      this.d.reportError(message)
    })
  }

  // ---- the game profile step ------------------------------------------------------------------------

  private async connectedFor(): Promise<ObsClient> {
    return this.ensureConnected().catch((err: unknown) => {
      throw new Error(this.words(err), { cause: err })
    })
  }

  /** OBS now, as the profile's fixed code, and whether the choice is already met. */
  async profilePlan(o: ProfileObs): Promise<{ before: string; already: boolean }> {
    const c = await this.connectedFor()
    await this.refreshOutputs(c)
    await this.refreshScenes(c)
    if (o.scene !== null && !this.scenes.includes(o.scene)) throw new Error(t('obs.err.sceneGone', { scene: o.scene }))
    if (o.start === 'replay' && this.replayBuffer === null) throw new Error(t('obs.err.replayUnavailable'))
    const now = { recording: this.recording, replayBuffer: this.replayBuffer, currentScene: this.currentScene }
    const startMet = o.start === 'record' ? this.recording : o.start === 'replay' ? this.replayBuffer === true : true
    const sceneMet = o.scene === null || this.currentScene === o.scene
    return { before: obsNowCode(o, now), already: startMet && sceneMet }
  }

  /** Switch the scene and start the output; returns exactly what Vizor started. */
  async profileApply(o: ProfileObs): Promise<ObsToken> {
    const c = await this.connectedFor()
    await this.refreshOutputs(c)
    await this.refreshScenes(c)
    const token: ObsToken = { startedRecord: false, startedReplay: false, prevScene: null, setScene: null }
    if (o.scene !== null && this.currentScene !== o.scene) {
      if (!this.scenes.includes(o.scene)) throw new Error(t('obs.err.sceneGone', { scene: o.scene }))
      const prev = this.currentScene
      await c.request('SetCurrentProgramScene', { sceneName: o.scene })
      this.currentScene = o.scene
      token.prevScene = prev
      token.setScene = o.scene
    }
    try {
      if (o.start === 'record' && !this.recording) {
        await c.request('StartRecord')
        this.recording = true
        token.startedRecord = true
      }
      if (o.start === 'replay' && this.replayBuffer !== true) {
        if (this.replayBuffer === null) throw new Error(t('obs.err.replayUnavailable'))
        await c.request('StartReplayBuffer')
        this.replayBuffer = true
        token.startedReplay = true
      }
    } catch (err) {
      // The step failed as a whole: put the scene back so nothing is left half done.
      if (token.setScene !== null && token.prevScene !== null) {
        try {
          await c.request('SetCurrentProgramScene', { sceneName: token.prevScene })
        } catch (backErr) {
          this.d.log(`obs: the scene could not be put back after a failed start: ${(backErr as Error).message}`)
          throw new Error(t('obs.err.applyAndBack', { error: this.words(err), back: this.words(backErr) }), { cause: backErr })
        }
      }
      throw new Error(this.words(err), { cause: err })
    }
    this.d.log(`obs: game start: ${JSON.stringify(token)}`)
    this.changed()
    return token
  }

  /**
   * Put back what Vizor started: stop the output it started (one the person started is left alone)
   * and switch back to the previous scene when the scene is still the one Vizor chose.
   * Returns a note for the log, or null.
   */
  async profileUndo(token: ObsToken): Promise<string | null> {
    if (!token.startedRecord && !token.startedReplay && token.setScene === null) return null
    let c: ObsClient
    try {
      c = await this.ensureConnected()
    } catch (err) {
      // OBS was closed: its recording and replay buffer stopped with it; nothing is left to put back.
      if (err instanceof ObsError && err.code === 'not-running') return t('obs.note.obsClosed')
      throw new Error(this.words(err), { cause: err })
    }
    await this.refreshOutputs(c)
    await this.refreshScenes(c)
    const notes: string[] = []
    if (token.startedRecord) {
      if (this.recording) {
        await c.request('StopRecord')
        this.recording = false
      } else notes.push(t('obs.note.recordAlreadyStopped'))
    }
    if (token.startedReplay) {
      if (this.replayBuffer === true) {
        await c.request('StopReplayBuffer')
        this.replayBuffer = false
      } else notes.push(t('obs.note.replayAlreadyStopped'))
    }
    if (token.setScene !== null && token.prevScene !== null) {
      if (this.currentScene !== token.setScene) notes.push(t('obs.note.sceneChanged', { scene: this.currentScene ?? '-' }))
      else if (!this.scenes.includes(token.prevScene)) notes.push(t('obs.note.prevSceneGone', { scene: token.prevScene }))
      else {
        await c.request('SetCurrentProgramScene', { sceneName: token.prevScene })
        this.currentScene = token.prevScene
      }
    }
    this.changed()
    return notes.length > 0 ? notes.join(' ') : null
  }

  /** OBS now for the History tab (no connection: says so). */
  profileNow(token: ObsToken): string {
    if (this.conn !== 'connected') return 'obs not connected'
    const o: ProfileObs = { start: token.startedRecord ? 'record' : token.startedReplay ? 'replay' : 'none', scene: token.setScene }
    return obsNowCode(o, { recording: this.recording, replayBuffer: this.replayBuffer, currentScene: this.currentScene })
  }
}
