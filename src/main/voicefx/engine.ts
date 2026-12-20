/**
 * Runs vizor-voice-engine.exe as one child process and talks to it over the line protocol
 * (protocol.ts). The same rules as the microphone engine (mic/engine-manager.ts): spawned with
 * shell:false and a hidden window, request/response matched by id, a bad line is logged and never
 * a crash, a crashed engine is restarted with a growing delay and then reported, and a shutdown
 * only ever ends the process this class spawned (its PID's tree: the exe is a one-file launcher).
 *
 * Nothing here knows about Electron: the launcher, the spawn and the log are injected, so tests and
 * safe mode drive it with the in-process fake engine (fake.ts).
 */
import { EventEmitter } from 'node:events'
import { StringDecoder } from 'node:string_decoder'
import { VOICEFX_PROTOCOL, type VoiceFxDevices, type VoiceFxPhase, type VoiceFxSuppressor, type VoiceFxVoice } from '../../shared/voicefx' // dfn: VoiceFxSuppressor
import { defaultSpawn, ENGINE_STARTUP_MS, taskkillTree, type EngineChild, type LaunchSpec } from '../mic/engine-manager'
import { maskSecrets } from '../mic/protocol'
import { parseVoiceFxLine, type VoiceFxCommand, type VoiceFxEvent } from './protocol'
import { effectsForEngine, type VoiceFxEffects, type VoiceFxLogLine, type VoiceFxStats } from '../../shared/voicefx-effects' // vfxpresets
import { t } from '../i18n'
import type { TeammatesEngineState, TeammatesSuppressor } from '../../shared/teammates' // mate

export interface VoiceFxEngineOptions {
  /** What to spawn. May throw an Error that says why nothing can start (no engine found). */
  launch: () => LaunchSpec
  log: (line: string) => void
  spawn?: (spec: LaunchSpec) => EngineChild
  /** Force-end the process tree of a child we spawned (default: taskkill /T /F /PID on Windows). */
  killTree?: ((pid: number) => void) | null
  /** Delays before restart 1, 2, 3; its length is the restart limit. */
  backoffMs?: readonly number[]
  requestTimeoutMs?: number
  /** hello after spawning: the one-file exe unpacks itself first. */
  startupTimeoutMs?: number
  /** The voice list starts PowerShell twice. */
  voicesTimeoutMs?: number
  quitGraceMs?: number
  /** A run this long without a crash resets the restart counter. */
  stableMs?: number
  /** mate: ask for the voice list after the handshake (false for the Clean up teammates engine, which speaks nothing). */
  loadVoices?: boolean
}

export interface VoiceFxEngineStatus {
  phase: VoiceFxPhase
  running: boolean
  monitoring: boolean
  speaking: boolean
  error: string | null
  version: string | null
  restarts: number
  devices: VoiceFxDevices | null
  voices: VoiceFxVoice[] | null
  /** vfxpresets: hello.features of the running engine ([] when older than 1.1.0 or not started). */
  features: string[]
  previewing: boolean
  /** noise: why the running engine has no noise suppression (hello.noiseError), or null. */
  noiseError: string | null
  /** dfn: why the running engine has no Strong suppression (hello.deepfilterError), or null. */
  deepfilterError: string | null
  /** mate: the last "incoming" state (Clean up teammates), null before the first. */
  incoming: TeammatesEngineState | null
}

/** noise: the noise suppression values of a set or start command. */
export interface VoiceFxNoiseParams {
  noise?: boolean
  noiseStrength?: number
  /** dfn: which suppressor noise uses; sent together with noise (an engine 1.4.0 gets them as one "suppressor"). */
  suppressor?: VoiceFxSuppressor
  /** dfn: DeepFilterNet's attenuation limit in dB. */
  attenLimit?: number
}

type NoiseCommand = { noise?: boolean; noiseStrength?: number; suppressor?: 'off' | VoiceFxSuppressor; attenLimit?: number }

/**
 * noise: the values an engine without the "noise" feature is sent: none (it would ignore them).
 * dfn: an engine with "deepfilter" (1.4.0) gets on/off and the choice as one "suppressor" ("off" keeps its
 * choice) and the attenuation limit; an older one only noise and the strength. The service has refused
 * Strong for an older engine before this (VoiceFxService.requireNoise), so nothing is quietly swapped.
 */
function noiseForEngine(p: VoiceFxNoiseParams, features: readonly string[]): NoiseCommand {
  const deep = features.includes('deepfilter') // dfn
  if (!features.includes('noise') && !deep) return {}
  const out: NoiseCommand = {}
  // dfn: begin
  if (deep && p.noise !== undefined) out.suppressor = p.noise ? (p.suppressor ?? 'rnnoise') : 'off'
  else if (p.noise !== undefined) out.noise = p.noise
  if (deep && p.attenLimit !== undefined) out.attenLimit = p.attenLimit
  // dfn: end
  if (p.noiseStrength !== undefined) out.noiseStrength = p.noiseStrength
  return out
}

export interface VoiceFxEngineEvents {
  status: [VoiceFxEngineStatus]
  level: [number]
  /** A speak request finished: null, or the reason it failed. */
  spoken: [string | null]
  // vfxpresets: begin
  /** A preview finished: null, or the reason it failed. */
  previewed: [string | null]
  /** A prepareSample request finished: null, or the reason it failed. */
  sampleReady: [string | null]
  // vfxpresets: end
  /** mate: the incoming path changed by itself (its stream died); the state says why. */
  incoming: [TeammatesEngineState]
}

/** vfxpresets: how many protocol lines the debug log keeps. */
export const VOICEFX_LOG_LINES = 120

interface Pending {
  resolve: (e: VoiceFxEvent) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

type Reply<E extends VoiceFxEvent['event']> = Extract<VoiceFxEvent, { event: E }>

export class VoiceFxEngine extends EventEmitter<VoiceFxEngineEvents> {
  private readonly o: Required<Omit<VoiceFxEngineOptions, 'killTree'>> & { killTree: ((pid: number) => void) | null }
  private child: EngineChild | null = null
  private phase: VoiceFxPhase = 'idle'
  private running = false
  private monitoring = false
  private speaking = false
  private error: string | null = null
  private version: string | null = null
  private devices: VoiceFxDevices | null = null
  private voices: VoiceFxVoice[] | null = null
  // vfxpresets: begin
  private features: string[] = []
  private previewing = false
  /** The request id of the preview playing now; a "previewed" for an older one is not the end of this one. */
  private previewReq: number | null = null
  private readonly log: VoiceFxLogLine[] = []
  // vfxpresets: end
  private noiseError: string | null = null // noise
  private deepfilterError: string | null = null // dfn
  // mate: begin
  private incoming: TeammatesEngineState | null = null
  /** The last incomingStart, to carry on after a crash. Null once stopped. */
  private incomingWanted: { input: string; output: string; suppressor: TeammatesSuppressor } | null = null
  // mate: end
  private restarts = 0
  private seq = 0
  private pending = new Map<number, Pending>()
  private starting: Promise<void> | null = null
  private expectedExit = false
  private fatal: string | null = null
  /** The last start, to carry on after a crash. Null once stopped. */
  private wanted: { input: string; output: string } | null = null
  private restartTimer: NodeJS.Timeout | null = null
  private stableTimer: NodeJS.Timeout | null = null
  private exitWaiters: (() => void)[] = []
  /** Lines that were not valid protocol. The tests read it. */
  protocolProblems = 0

  constructor(options: VoiceFxEngineOptions) {
    super()
    this.o = {
      spawn: defaultSpawn,
      backoffMs: [1000, 2000, 4000],
      requestTimeoutMs: 5000,
      startupTimeoutMs: ENGINE_STARTUP_MS,
      voicesTimeoutMs: 30000,
      quitGraceMs: 3000,
      stableMs: 30000,
      loadVoices: true, // mate
      ...options,
      killTree: options.killTree === undefined ? (process.platform === 'win32' ? taskkillTree : null) : options.killTree
    }
  }

  status(): VoiceFxEngineStatus {
    return {
      phase: this.phase,
      running: this.running,
      monitoring: this.monitoring,
      speaking: this.speaking,
      error: this.error,
      version: this.version,
      restarts: this.restarts,
      devices: this.devices,
      voices: this.voices,
      features: [...this.features],
      previewing: this.previewing,
      noiseError: this.noiseError, // noise
      deepfilterError: this.deepfilterError, // dfn
      incoming: this.incoming // mate
    }
  }

  // ---- commands ------------------------------------------------------------------------------

  /** Spawn and handshake once; later calls share it. */
  ensure(): Promise<void> {
    if (this.phase === 'ready') return Promise.resolve()
    if (this.starting) return this.starting
    if (this.phase === 'stopping') return Promise.reject(new Error(t('audio.vfx.error.shuttingDown')))
    if (this.phase === 'restarting') return Promise.reject(new Error(t('audio.vfx.error.restartingNow')))
    this.restarts = 0
    this.fatal = null
    this.starting = this.spawnAndHandshake().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  async refreshDevices(): Promise<VoiceFxDevices> {
    await this.ensure()
    const e = await this.request('devices', { cmd: 'devices' })
    this.devices = { inputs: e.inputs, outputs: e.outputs, defaultInput: e.defaultInput, defaultOutput: e.defaultOutput }
    this.emitStatus()
    return this.devices
  }

  async refreshVoices(): Promise<VoiceFxVoice[]> {
    await this.ensure()
    const e = await this.request('voices', { cmd: 'voices' }, this.o.voicesTimeoutMs)
    this.voices = e.voices
    this.emitStatus()
    return e.voices
  }

  async start(input: string, output: string, params: { crackle: number; bass: number; monitorVolume: number } & Partial<VoiceFxEffects> & VoiceFxNoiseParams): Promise<void> {
    await this.ensure()
    const { monitorVolume, noise, noiseStrength, suppressor, attenLimit, ...effects } = params // dfn: suppressor, attenLimit
    await this.request('state', { cmd: 'set', ...effectsForEngine(effects, this.features), ...noiseForEngine({ noise, noiseStrength, suppressor, attenLimit }, this.features), monitorVolume })
    const st = await this.request('state', { cmd: 'start', input, output })
    if (!st.running) throw new Error(st.error ?? t('audio.vfx.error.didNotStart'))
    this.wanted = { input, output }
    this.error = null
    this.emitStatus()
  }

  async stop(): Promise<void> {
    this.wanted = null
    if (this.phase !== 'ready' || !this.child) {
      this.running = false
      this.monitoring = false
      this.emitStatus()
      return
    }
    await this.request('state', { cmd: 'stop' })
  }

  /** Effect and monitor settings. Sent only while the engine is up; a later start sends them again. */
  async set(params: Partial<VoiceFxEffects> & { monitor?: boolean; monitorVolume?: number } & VoiceFxNoiseParams): Promise<void> {
    if (this.phase !== 'ready') {
      if (params.monitor === true) throw new Error(t('audio.vfx.error.startFirst'))
      return
    }
    const { monitor, monitorVolume, noise, noiseStrength, suppressor, attenLimit, ...effects } = params // dfn: suppressor, attenLimit
    await this.request('state', {
      cmd: 'set',
      ...effectsForEngine(effects, this.features),
      ...noiseForEngine({ noise, noiseStrength, suppressor, attenLimit }, this.features), // noise; dfn: suppressor, attenLimit
      ...(monitor !== undefined ? { monitor } : {}),
      ...(monitorVolume !== undefined ? { monitorVolume } : {})
    })
  }

  // vfxpresets: begin
  /** Play the sample with these effects on the Windows default output (never the cable). Answers at once; "previewed" ends it. */
  async preview(req: { text: string; voice: string | null; effects: VoiceFxEffects }): Promise<void> {
    await this.ensure()
    if (!this.features.includes('preview')) throw new Error(t('audio.vfx.error.oldEngine', { version: this.version ?? '?' }))
    this.previewReq = this.seq + 1 // request() takes the next id synchronously
    await this.request('state', { cmd: 'preview', text: req.text, voice: req.voice, effects: req.effects })
  }

  async stopPreview(): Promise<void> {
    if (this.phase !== 'ready' || !this.features.includes('preview')) return
    await this.request('state', { cmd: 'stopPreview' })
  }

  /** Have the engine speak and keep the sample now, so the first preview starts at once. "sampleReady" ends it. */
  async prepareSample(req: { text: string; voice: string | null }): Promise<void> {
    await this.ensure()
    if (!this.features.includes('preview')) throw new Error(t('audio.vfx.error.oldEngine', { version: this.version ?? '?' }))
    await this.request('state', { cmd: 'prepareSample', text: req.text, voice: req.voice })
  }

  /** The engine's timing numbers; null when the engine is not up or too old to tell. */
  async stats(): Promise<VoiceFxStats | null> {
    if (this.phase !== 'ready' || !this.features.includes('stats')) return null
    const e = await this.request('stats', { cmd: 'stats' })
    return {
      running: e.running,
      rate: e.rate,
      blockMs: e.blockMs,
      procMsAvg: e.procMsAvg,
      procMsMax: e.procMsMax,
      pitchDelayMs: e.pitchDelayMs,
      streamLatencyMs: e.streamLatencyMs,
      lastPreview: e.lastPreview,
      hostApi: e.hostApi, // vfxlat
      measuredMs: e.measuredMs, // vfxlat
      noise: e.noise, // noise
      cpuPercent: e.cpuPercent // noise
    }
  }

  /** The last protocol lines both ways, oldest first (level events and the stats polling are left out). */
  protocolLog(): VoiceFxLogLine[] {
    return this.log.map((l) => ({ ...l }))
  }

  private record(dir: 'in' | 'out', line: string): void {
    this.log.push({ at: Date.now(), dir, line: maskSecrets(line).slice(0, 500) })
    if (this.log.length > VOICEFX_LOG_LINES) this.log.splice(0, this.log.length - VOICEFX_LOG_LINES)
  }
  // vfxpresets: end

  // mate: begin ---- Clean up teammates (engine 1.5.0, feature "incoming") ---------------------------

  private needIncoming(): void {
    if (!this.features.includes('incoming')) throw new Error(t('audio.mate.error.oldEngine', { version: this.version ?? '?' }))
  }

  private takeIncoming(e: TeammatesEngineState): TeammatesEngineState {
    const { running, input, output, suppressor, error, level, stats } = e
    this.incoming = { running, input, output, suppressor, error, level, stats }
    return this.incoming
  }

  /** Start (or restart with new devices) the incoming path: cable recording end -> suppressor -> output. */
  async incomingStart(req: { input: string; output: string; suppressor: TeammatesSuppressor }): Promise<TeammatesEngineState> {
    await this.ensure()
    this.needIncoming()
    const st = this.takeIncoming(await this.request('incoming', { cmd: 'incomingStart', ...req }))
    if (!st.running) throw new Error(st.error ?? t('audio.mate.error.didNotStart'))
    this.incomingWanted = { ...req }
    this.emitStatus()
    return st
  }

  async incomingStop(): Promise<void> {
    this.incomingWanted = null
    if (this.phase !== 'ready' || !this.child || !this.features.includes('incoming')) {
      if (this.incoming) this.incoming = { ...this.incoming, running: false, level: 0 }
      this.emitStatus()
      return
    }
    this.takeIncoming(await this.request('incoming', { cmd: 'incomingStop' }))
    this.emitStatus()
  }

  /** Change the suppressor; live when the path runs. Nothing is sent while the engine is down (a start sends it). */
  async incomingSet(suppressor: TeammatesSuppressor): Promise<void> {
    if (this.incomingWanted) this.incomingWanted = { ...this.incomingWanted, suppressor }
    if (this.phase !== 'ready') return
    this.needIncoming()
    this.takeIncoming(await this.request('incoming', { cmd: 'incomingSet', suppressor }))
    this.emitStatus()
  }

  /** The level and latency numbers now; null when the engine is not up or too old. */
  async incomingStatus(): Promise<TeammatesEngineState | null> {
    if (this.phase !== 'ready' || !this.features.includes('incoming')) return null
    return this.takeIncoming(await this.request('incoming', { cmd: 'incomingStatus' }))
  }
  // mate: end

  async speak(req: { text: string; voice: string | null; rate: number; output: string | null; hear: boolean }): Promise<void> {
    await this.ensure()
    await this.request('state', { cmd: 'speak', ...req })
  }

  async stopSpeaking(): Promise<void> {
    if (this.phase !== 'ready') return
    await this.request('state', { cmd: 'stopSpeaking' })
  }

  /** Quit the engine and wait for it. Returns problems worth telling the user about (empty when clean). */
  async shutdown(): Promise<string[]> {
    const problems: string[] = []
    this.wanted = null
    this.incomingWanted = null // mate
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = null
    if (this.stableTimer) clearTimeout(this.stableTimer)
    this.stableTimer = null
    const child = this.child
    if (!child) {
      this.setPhase('idle')
      return problems
    }
    this.expectedExit = true
    this.setPhase('stopping')
    const exited = new Promise<void>((r) => this.exitWaiters.push(r))
    this.write({ cmd: 'quit' })
    try {
      child.stdin?.end()
    } catch (err) {
      this.o.log(`voicefx engine: closing stdin failed: ${(err as Error).message}`)
    }
    if (!(await raceExit(exited, this.o.quitGraceMs))) {
      this.o.log(`voicefx engine: pid ${child.pid ?? '?'} did not quit in ${this.o.quitGraceMs} ms; terminating it`)
      this.forceEnd(child)
      if (!(await raceExit(exited, 3000))) problems.push(t('audio.vfx.error.didNotStop', { pid: String(child.pid ?? '?') }))
    }
    this.child = null
    this.setPhase('idle')
    return problems
  }

  // ---- spawning ------------------------------------------------------------------------------

  private async spawnAndHandshake(): Promise<void> {
    this.setPhase('starting')
    this.error = null
    let spec: LaunchSpec
    try {
      spec = this.o.launch()
    } catch (err) {
      this.error = (err as Error).message
      this.setPhase('idle')
      throw err
    }
    let child: EngineChild
    try {
      child = this.o.spawn(spec)
    } catch (err) {
      this.error = t('audio.vfx.error.couldNotStart', { message: (err as Error).message })
      this.setPhase('idle')
      throw new Error(this.error, { cause: err })
    }
    this.child = child
    this.expectedExit = false
    this.attach(child)
    this.o.log(`voicefx engine: started ${spec.command} (pid ${child.pid ?? '?'})`)
    try {
      const hello = await this.request('hello', { cmd: 'hello' }, this.o.startupTimeoutMs, true)
      this.version = hello.version
      this.features = hello.features // vfxpresets
      this.noiseError = hello.noiseError // noise
      this.deepfilterError = hello.deepfilterError // dfn
      if (hello.protocol !== VOICEFX_PROTOCOL) throw new Error(t('audio.vfx.error.protocol', { engine: String(hello.protocol), app: String(VOICEFX_PROTOCOL) }))
      if (hello.error !== null) throw new Error(t('audio.vfx.error.noAudio', { message: hello.error }))
    } catch (err) {
      const message = (err as Error).message
      this.error = message
      this.fatal = message // a wrong, broken or silent engine is not retried
      this.terminate('handshake failed')
      throw err
    }
    this.setPhase('ready')
    this.armStable()
    try {
      await this.refreshDevices()
    } catch (err) {
      this.o.log(`voicefx engine: devices failed: ${(err as Error).message}`)
    }
    // The voice list takes a few seconds (PowerShell); it arrives by itself.
    if (this.o.loadVoices) this.refreshVoices().catch((err: unknown) => { // mate: not for the teammates engine
      this.o.log(`voicefx engine: voices failed: ${(err as Error).message}`)
      // An engine that died meanwhile has its own, better message (restarting, gave up).
      if (this.phase !== 'ready') return
      this.error = t('audio.vfx.error.voices', { message: (err as Error).message })
      this.emitStatus()
    })
    const w = this.wanted
    if (w) {
      // Back after a crash: carry on where it left off.
      try {
        const st = await this.request('state', { cmd: 'start', input: w.input, output: w.output })
        if (!st.running) throw new Error(st.error ?? t('audio.vfx.error.didNotStart'))
      } catch (err) {
        this.wanted = null
        this.error = t('audio.vfx.error.couldNotRestart', { message: (err as Error).message })
        this.emitStatus()
      }
    }
    // mate: begin (the incoming path, the same way)
    const iw = this.incomingWanted
    if (iw) {
      try {
        const st = this.takeIncoming(await this.request('incoming', { cmd: 'incomingStart', ...iw }))
        if (!st.running) throw new Error(st.error ?? t('audio.mate.error.didNotStart'))
        this.emitStatus()
      } catch (err) {
        this.incomingWanted = null
        this.error = t('audio.vfx.error.couldNotRestart', { message: (err as Error).message })
        this.emitStatus()
      }
    }
    // mate: end
  }

  private attach(child: EngineChild): void {
    const decoder = new StringDecoder('utf8')
    let buffer = ''
    child.stdout?.on('data', (chunk: Buffer | string) => {
      buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk)
      let nl = buffer.indexOf('\n')
      while (nl >= 0) {
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 1)
        if (line.trim() !== '') this.onLine(line)
        nl = buffer.indexOf('\n')
      }
      if (buffer.length > 1_000_000) {
        this.problem(`${buffer.length} characters without a line break; dropped`, buffer.slice(0, 120))
        buffer = ''
      }
    })
    let errBuffer = ''
    const errDecoder = new StringDecoder('utf8')
    child.stderr?.on('data', (chunk: Buffer | string) => {
      errBuffer += typeof chunk === 'string' ? chunk : errDecoder.write(chunk)
      let nl = errBuffer.indexOf('\n')
      while (nl >= 0) {
        const line = errBuffer.slice(0, nl).trim()
        errBuffer = errBuffer.slice(nl + 1)
        if (line !== '') this.o.log(`voicefx engine stderr: ${maskSecrets(line).slice(0, 500)}`)
        nl = errBuffer.indexOf('\n')
      }
      if (errBuffer.length > 20000) errBuffer = errBuffer.slice(-2000)
    })
    child.stdin?.on('error', (err: Error) => this.o.log(`voicefx engine: stdin error: ${err.message}`))
    child.on('error', (err) => {
      this.o.log(`voicefx engine: process error: ${err.message}`)
      if (this.child === child && child.pid === undefined) this.onExit(child, null, null, err.message)
    })
    child.on('exit', (code, signal) => this.onExit(child, code, signal, null))
  }

  // ---- incoming ------------------------------------------------------------------------------

  private problem(message: string, sample: string): void {
    this.protocolProblems += 1
    this.o.log(`voicefx engine: protocol error: ${message}: ${maskSecrets(sample)}`)
  }

  private onLine(line: string): void {
    const parsed = parseVoiceFxLine(line)
    if (!parsed.ok || (parsed.event.event !== 'level' && parsed.event.event !== 'stats')) this.record('in', line) // vfxpresets
    if (!parsed.ok) {
      this.problem(parsed.message, parsed.sample)
      return
    }
    const e = parsed.event
    switch (e.event) {
      case 'level':
        this.emit('level', e.level)
        return
      case 'state':
        this.running = e.running
        this.monitoring = e.monitor
        this.speaking = e.speaking
        this.previewing = e.previewing // vfxpresets
        if (e.error !== null) this.error = e.error
        if (!e.running) this.wanted = null
        this.emitStatus()
        break
      case 'spoken':
        this.speaking = false
        this.emit('spoken', e.error)
        this.emitStatus()
        return
      // vfxpresets: begin
      case 'previewed':
        if (e.id !== this.previewReq) return // an earlier preview, replaced by the one playing now
        this.previewReq = null
        this.previewing = false
        this.emit('previewed', e.error)
        this.emitStatus()
        return
      case 'sampleReady':
        this.emit('sampleReady', e.error)
        return
      // vfxpresets: end
      // mate: begin
      case 'incoming':
        if (e.id === undefined) {
          // Nobody asked: the stream died by itself.
          this.takeIncoming(e)
          if (!e.running) this.incomingWanted = null
          if (e.error !== null) this.o.log(`voicefx engine: incoming: ${e.error}`)
          this.emit('incoming', this.incoming as TeammatesEngineState)
          this.emitStatus()
          return
        }
        break
      // mate: end
      case 'error':
        if (e.id === undefined) {
          // Nobody asked: the engine has something to say by itself.
          this.error = e.message
          this.o.log(`voicefx engine: ${e.message}`)
          this.emitStatus()
          return
        }
        break
      default:
        break
    }
    const id = 'id' in e ? e.id : undefined
    if (typeof id !== 'number') return
    const p = this.pending.get(id)
    if (!p) return
    this.pending.delete(id)
    clearTimeout(p.timer)
    if (e.event === 'error') p.reject(new Error(e.message))
    else p.resolve(e)
  }

  // ---- requests ------------------------------------------------------------------------------

  private request<E extends VoiceFxEvent['event']>(expect: E, cmd: VoiceFxCommand, timeoutMs = this.o.requestTimeoutMs, duringStart = false): Promise<Reply<E>> {
    if (!duringStart && this.phase !== 'ready') return Promise.reject(new Error(t('audio.vfx.error.notRunning')))
    return new Promise<Reply<E>>((resolve, reject) => {
      const id = ++this.seq
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(t('audio.vfx.error.noAnswer', { cmd: cmd.cmd, ms: String(timeoutMs) })))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (e) => {
          if (e.event === expect) resolve(e as Reply<E>)
          else reject(new Error(`unexpected reply "${e.event}" to ${cmd.cmd}`))
        },
        reject,
        timer
      })
      if (!this.write({ ...cmd, id })) {
        this.pending.delete(id)
        clearTimeout(timer)
        reject(new Error(t('audio.vfx.error.notRunning')))
      }
    })
  }

  private write(obj: object): boolean {
    const stdin = this.child?.stdin
    if (!stdin || stdin.destroyed || !stdin.writable) return false
    const line = JSON.stringify(obj)
    if ((obj as { cmd?: unknown }).cmd !== 'stats') this.record('out', line) // vfxpresets: the Debug view asks every second
    stdin.write(`${line}\n`, 'utf8')
    return true
  }

  // ---- exit and the watchdog -----------------------------------------------------------------

  private onExit(child: EngineChild, code: number | null, signal: NodeJS.Signals | null, spawnError: string | null): void {
    if (this.child !== child) return
    this.child = null
    if (this.stableTimer) clearTimeout(this.stableTimer)
    this.stableTimer = null
    const why = spawnError ?? (signal ? `signal ${signal}` : `exit code ${code ?? '?'}`)
    for (const [id, p] of [...this.pending]) {
      this.pending.delete(id)
      clearTimeout(p.timer)
      p.reject(new Error(t('audio.vfx.error.stopped', { why })))
    }
    this.running = false
    this.monitoring = false
    if (this.incoming) this.incoming = { ...this.incoming, running: false, level: 0 } // mate
    if (this.speaking) {
      this.speaking = false
      this.emit('spoken', t('audio.vfx.error.stopped', { why }))
    }
    // vfxpresets: begin
    if (this.previewing) {
      this.previewing = false
      this.emit('previewed', t('audio.vfx.error.stopped', { why }))
    }
    // vfxpresets: end
    for (const w of this.exitWaiters.splice(0)) w()
    if (this.expectedExit) {
      this.o.log(`voicefx engine: exited (${why})`)
      this.setPhase('idle')
      return
    }
    this.o.log(`voicefx engine: ended unexpectedly (${why})`)
    if (this.fatal !== null) {
      this.error = this.fatal
      this.setPhase('failed')
      return
    }
    const limit = this.o.backoffMs.length
    if (this.restarts >= limit) {
      this.error = t('audio.vfx.error.gaveUp', { times: String(limit + 1), why })
      this.wanted = null
      this.setPhase('failed')
      return
    }
    const delay = this.o.backoffMs[this.restarts] ?? 1000
    this.restarts += 1
    this.error = t('audio.vfx.error.restarting', { why, attempt: String(this.restarts), limit: String(limit) })
    const notice = this.error
    this.setPhase('restarting')
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      this.starting = this.spawnAndHandshake()
        .then(() => {
          if (this.error === notice) this.error = null
          this.emitStatus()
        })
        .catch((err: unknown) => this.o.log(`voicefx engine: restart ${this.restarts} failed: ${(err as Error).message}`))
        .finally(() => {
          this.starting = null
        })
    }, delay)
  }

  private terminate(reason: string): void {
    const child = this.child
    if (!child) return
    this.o.log(`voicefx engine: terminating pid ${child.pid ?? '?'} (${reason})`)
    try {
      child.stdin?.end()
    } catch (err) {
      this.o.log(`voicefx engine: closing stdin failed: ${(err as Error).message}`)
    }
    this.forceEnd(child)
  }

  /** Only ever the process this class spawned, by its PID. */
  private forceEnd(child: EngineChild): void {
    const pid = child.pid
    if (pid !== undefined && this.o.killTree) {
      try {
        this.o.killTree(pid)
        return
      } catch (err) {
        this.o.log(`voicefx engine: ending the process tree failed (${(err as Error).message}); ending the process only`)
      }
    }
    child.kill()
  }

  private armStable(): void {
    if (this.stableTimer) clearTimeout(this.stableTimer)
    this.stableTimer = setTimeout(() => {
      this.stableTimer = null
      this.restarts = 0
    }, this.o.stableMs)
    this.stableTimer.unref()
  }

  private setPhase(phase: VoiceFxPhase): void {
    this.phase = phase
    if (phase === 'idle' || phase === 'failed') {
      this.running = false
      this.monitoring = false
      if (this.incoming) this.incoming = { ...this.incoming, running: false, level: 0 } // mate
    }
    this.emitStatus()
  }

  private emitStatus(): void {
    this.emit('status', this.status())
  }
}

async function raceExit(exited: Promise<void>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<boolean>((r) => {
    timer = setTimeout(() => r(false), ms)
  })
  const result = await Promise.race([exited.then(() => true), timeout])
  if (timer) clearTimeout(timer)
  return result
}
