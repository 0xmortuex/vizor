/**
 * The voice changer and text-to-speech (Audio page, Voice changer tab), behind the IPC channels
 * voicefx:*. Owns voicefx.json, the engine client, the start/stop hotkey and the two rules about
 * the microphone cable:
 *
 *   - the voice changer and the microphone engine (micboost) both write to CABLE Input, so one is
 *     refused while the other runs (MicService asks `cableUser()` the other way round);
 *   - text-to-speech and the voice changer never run at the same time (Vizor's rule).
 *
 * Everything that touches the system is injected; tests and safe mode use the in-process fake engine.
 */
import fs from 'node:fs'
import {
  addPhrase,
  createDefaultVoiceFxFile,
  removePhrase,
  resolveVoiceFxOutput,
  VOICEFX_FILE_VERSION,
  VOICEFX_MAX_PHRASES,
  VOICEFX_NOISE_DEFAULTS, // noise
  VOICEFX_DFN_DEFAULTS, // dfn
  type VoiceFxSuppressor, // dfn
  voiceFxFileSchema,
  type VoiceFxFile,
  type VoiceFxPatch,
  type VoiceFxSnapshot
} from '../../shared/voicefx'
import type { AppHotkey } from '../../shared/sound-hotkeys'
import type { EngineChild, LaunchSpec } from '../mic/engine-manager'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { checkAssignmentKey } from '../voice/key-check'
import { t } from '../i18n'
import { locateVoiceEngine } from './discovery'
import { VoiceFxEngine, type VoiceFxEngineOptions, type VoiceFxNoiseParams } from './engine'
import { FakeVoiceFxChild } from './fake'
// vfxpresets: begin
import { effectsOf, needsEffectsEngine, VOICEFX_EXTRA_OFF, VOICEFX_EFFECT_KEYS, VOICEFX_PRESETS, type VoiceFxDebug, type VoiceFxEffects, type VoiceFxPresetId } from '../../shared/voicefx-effects'
// vfxpresets: end
import { bareDeviceName, isOwnCableLoop, parsePaOpenFailure, plainOpenError, type MicDocProblemKind } from '../../shared/micdoc' // micdoc

export const VOICEFX_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  // vfxpresets: 1 -> 2 adds the preset effects, all off: the voice sounds as before (crackle and bass kept).
  1: (raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('voicefx.json version 1 is not an object')
    return { ...(raw as Record<string, unknown>), ...VOICEFX_EXTRA_OFF, version: 2 }
  },
  // noise: 2 -> 3 adds noise suppression, off: the voice sounds as before.
  2: (raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('voicefx.json version 2 is not an object')
    return { ...(raw as Record<string, unknown>), ...VOICEFX_NOISE_DEFAULTS, version: 3 }
  },
  // dfn: 3 -> 4 adds the suppressor choice: Standard (RNNoise), what version 3 used.
  3: (raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('voicefx.json version 3 is not an object')
    return { ...(raw as Record<string, unknown>), ...VOICEFX_DFN_DEFAULTS, version: 4 }
  },
}

export const VOICEFX_SPEC: VersionedFileSpec<VoiceFxFile> = {
  label: 'voicefx.json',
  version: VOICEFX_FILE_VERSION,
  schema: voiceFxFileSchema,
  migrations: VOICEFX_MIGRATIONS,
  createDefault: createDefaultVoiceFxFile
}

export interface VoiceFxRegistrar {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export interface VoiceFxDeps {
  filePath: string
  /** Safe mode: the in-process fake engine is used; no audio device is opened. */
  safeMode: boolean
  /** The folder that holds engine\vizor-voice-engine.exe in an install. */
  resourcesDir: string
  /** The engine project's dist exe (default: the owner's build folder). */
  distPath?: string
  log: (line: string) => void
  /** A reason no hotkey is registered (safe mode), or null. */
  hotkeysOff: string | null
  registrar: VoiceFxRegistrar
  /** Keys the rest of the app owns, named for a sentence. */
  others: () => AppHotkey[]
  /** True while the microphone engine (micboost) sends to the cable. */
  micRunning: () => boolean
  /** micdoc: Windows would not open the chosen microphone (or null: it opened). Checked and shown by the micdoc service. */
  inputTrouble?: (p: { kind: MicDocProblemKind; device: string; detail: string } | null) => void
  push: (snapshot: VoiceFxSnapshot) => void
  pushLevel: (level: number) => void
  exists?: (p: string) => boolean
  /** Replace the process launcher (tests). Safe mode always uses the fake engine. */
  spawn?: (spec: LaunchSpec) => EngineChild
  engine?: Partial<Omit<VoiceFxEngineOptions, 'launch' | 'log' | 'spawn'>>
}

export class VoiceFxService {
  private readonly store: VersionedStore<VoiceFxFile>
  readonly engine: VoiceFxEngine
  private serviceError: string | null = null
  private hotkeyProblem: string | null = null
  private registeredKey: string | null = null
  private subscribed = false
  // vfxpresets: begin
  private previewing: VoiceFxPresetId | null = null
  /** The sample (text + voice) the running engine has spoken and kept, or null. */
  private sampleKey: string | null = null
  // vfxpresets: end

  constructor(private readonly d: VoiceFxDeps) {
    this.store = VersionedStore.open(d.filePath, VOICEFX_SPEC)
    const fake = d.safeMode && !d.spawn
    this.engine = new VoiceFxEngine({
      ...d.engine,
      log: (line) => d.log(line),
      launch: () => this.launchSpec(),
      ...(fake ? { spawn: () => new FakeVoiceFxChild(), killTree: null } : d.spawn ? { spawn: d.spawn } : {})
    })
    this.engine.on('status', (st) => {
      if (st.phase !== 'ready') this.sampleKey = null // vfxpresets: a new engine process keeps no sample
      if (!st.previewing) this.previewing = null // vfxpresets
      this.push()
    })
    // vfxpresets: begin
    this.engine.on('previewed', (error) => {
      this.previewing = null
      if (error !== null) {
        this.serviceError = t('audio.vfx.error.preview', { message: error })
        d.log(`voicefx: preview failed: ${error}`)
      } else {
        this.sampleKey = this.sampleNow().key
      }
      this.push()
    })
    // vfxpresets: end
    this.engine.on('level', (level) => {
      if (this.subscribed) d.pushLevel(level)
    })
    this.engine.on('spoken', (error) => {
      if (error !== null) {
        this.serviceError = t('audio.vfx.error.spoken', { message: error })
        d.log(`voicefx: speaking failed: ${error}`)
      }
      this.push()
    })
  }

  // ---- state ---------------------------------------------------------------------------------

  private locate(): ReturnType<typeof locateVoiceEngine> {
    return locateVoiceEngine({
      setting: this.store.get().enginePath,
      resourcesDir: this.d.resourcesDir,
      ...(this.d.distPath ? { distPath: this.d.distPath } : {}),
      exists: this.d.exists ?? ((p) => fs.existsSync(p))
    })
  }

  snapshot(): VoiceFxSnapshot {
    const file = this.store.get()
    const e = this.engine.status()
    const engine = this.locate()
    const missing = engine.path === null && !this.d.safeMode ? notFound(engine) : null
    return {
      file,
      loadError: this.store.loadError,
      phase: e.phase,
      running: e.running,
      monitoring: e.monitoring,
      speaking: e.speaking,
      output: resolveVoiceFxOutput(file.outputName, e.devices?.outputs ?? null, file.inputName), // micdoc: never a loop
      devices: e.devices,
      voices: e.voices,
      error: this.serviceError ?? this.plainEngineError(e.error, file.inputName, file.outputName) ?? missing, // micdoc: plain words for a PortAudio failure
      engine,
      engineVersion: e.version,
      hotkeyProblem: this.hotkeyProblem,
      safeMode: this.d.safeMode,
      // vfxpresets: begin
      engineFeatures: e.features,
      previewing: this.previewing,
      sampleReady: this.sampleKey !== null && this.sampleKey === this.sampleNow().key,
      // vfxpresets: end
      noiseError: e.noiseError, // noise
      deepfilterError: e.deepfilterError // dfn
    }
  }

  private push(): void {
    this.d.push(this.snapshot())
  }

  /** True while the voice changer sends to the cable (MicService refuses to start then). */
  isRunning(): boolean {
    return this.engine.status().running
  }

  /** Opening the tab starts the engine (no audio) so the device and voice lists are real. */
  subscribe(on: boolean): VoiceFxSnapshot {
    this.subscribed = on
    if (on && this.engine.status().phase === 'idle') {
      this.engine.ensure().then(
        () => this.prepareSample(), // vfxpresets
        (err: unknown) => {
          this.d.log(`voicefx: engine not started when the tab opened: ${(err as Error).message}`)
          this.push()
        }
      )
    } else if (on && this.engine.status().phase === 'ready') {
      this.prepareSample() // vfxpresets
    }
    return this.snapshot()
  }

  /** mate: also the Clean up teammates engine's (the same exe, its own process). */
  launchSpec(): LaunchSpec {
    if (this.d.safeMode) return { command: 'fake-vizor-voice-engine', args: [] }
    const loc = this.locate()
    if (loc.path === null) throw new Error(notFound(loc))
    return { command: loc.path, args: [] }
  }

  // ---- the voice changer ----------------------------------------------------------------------

  async start(): Promise<VoiceFxSnapshot> {
    this.serviceError = null
    let input: string | null = null // micdoc
    let output: string | null = null // micdoc
    try {
      if (this.d.micRunning()) throw new Error(t('audio.vfx.error.micRunning'))
      await this.engine.ensure()
      const st = this.engine.status()
      if (st.speaking) throw new Error(t('audio.vfx.error.ttsPlaying'))
      const f = this.store.get()
      input = f.inputName // micdoc
      // micdoc: begin (the loop guard: the mic must not be the recording end of the cable the voice changer plays into)
      const plain = resolveVoiceFxOutput(f.outputName, st.devices?.outputs ?? null)
      if (f.inputName !== null && plain !== null && isOwnCableLoop(f.inputName, plain)) {
        this.d.log(`voicefx: not started: the microphone "${f.inputName}" records the cable "${plain}" the voice changer plays into (a loop)`)
        throw new Error(t('micdoc.loop', { input: bareDeviceName(f.inputName), output: bareDeviceName(plain) }))
      }
      output = resolveVoiceFxOutput(f.outputName, st.devices?.outputs ?? null, f.inputName)
      // micdoc: end
      if (f.inputName === null || output === null) throw new Error(t('audio.vfx.error.pickDevices'))
      this.requireEffects(f) // vfxpresets
      this.requireNoise(f.noiseSuppression, f.noiseSuppressor) // noise; dfn: the suppressor
      await this.engine.start(f.inputName, output, { ...effectsOf(f), monitorVolume: f.monitorVolume, noise: f.noiseSuppression, noiseStrength: f.noiseStrength, suppressor: f.noiseSuppressor, attenLimit: f.noiseAttenLimit }) // dfn: suppressor, attenLimit
    } catch (err) {
      // micdoc: begin (a PortAudio open failure in plain words; the raw text goes to the log and the micdoc Debug view)
      const raw = (err as Error).message
      const failure = parsePaOpenFailure(raw)
      const plain = failure === null ? null : plainOpenError(raw, { input, output }, t)
      if (failure !== null && plain !== null) {
        this.d.log(`voicefx: start failed: ${raw}`)
        if (failure.side !== 'output' && input !== null) this.d.inputTrouble?.({ kind: 'openFailed', device: input, detail: raw })
        this.serviceError = plain
        this.push()
        throw new Error(plain, { cause: err })
      }
      // micdoc: end
      this.serviceError = raw
      this.push()
      throw err
    }
    if (input !== null) this.d.inputTrouble?.(null) // micdoc: the mic opened
    this.push()
    return this.snapshot()
  }

  /** micdoc: the engine's own error, with a PortAudio open failure said in plain words (the raw text is logged where it arises). */
  private plainEngineError(raw: string | null, input: string | null, output: string | null): string | null {
    if (raw === null) return null
    return plainOpenError(raw, { input, output: output ?? this.snapshotOutput() }, t) ?? raw
  }

  private snapshotOutput(): string | null {
    const f = this.store.get()
    return resolveVoiceFxOutput(f.outputName, this.engine.status().devices?.outputs ?? null, f.inputName)
  }

  async stop(): Promise<VoiceFxSnapshot> {
    this.serviceError = null
    await this.engine.stop()
    this.push()
    return this.snapshot()
  }

  /** The hotkey: start when off, stop when on. A failure is shown on the tab and logged. */
  toggle(): void {
    const action = this.isRunning() ? this.stop() : this.start()
    action.catch((err: unknown) => this.d.log(`voicefx: hotkey failed: ${(err as Error).message}`))
  }

  async monitor(on: boolean): Promise<VoiceFxSnapshot> {
    if (on && !this.isRunning()) throw new Error(t('audio.vfx.error.startFirst'))
    await this.engine.set({ monitor: on })
    return this.snapshot()
  }

  async set(patch: VoiceFxPatch): Promise<VoiceFxSnapshot> {
    // noise: refused before it is saved. dfn: so is choosing Strong, on or off, with an engine that lacks it.
    const cur = this.store.get()
    this.requireNoise(patch.noiseSuppression === true || patch.noiseSuppressor === 'deepfilter', patch.noiseSuppressor ?? cur.noiseSuppressor)
    const f = this.store.update((cur) => ({ ...cur, ...patch }))
    const send: Partial<VoiceFxEffects> & { monitorVolume?: number } & VoiceFxNoiseParams = {}
    // vfxpresets: every effect value, not only crackle and bass
    for (const k of VOICEFX_EFFECT_KEYS) if (patch[k] !== undefined) send[k] = patch[k]
    if (patch.monitorVolume !== undefined) send.monitorVolume = patch.monitorVolume
    // noise; dfn: on/off and the choice always go together (the engine needs both to know what to run)
    if (patch.noiseSuppression !== undefined || patch.noiseSuppressor !== undefined) {
      send.noise = f.noiseSuppression
      send.suppressor = f.noiseSuppressor
    }
    if (patch.noiseAttenLimit !== undefined) send.attenLimit = patch.noiseAttenLimit // dfn
    if (patch.noiseStrength !== undefined) send.noiseStrength = patch.noiseStrength // noise
    if (VOICEFX_EFFECT_KEYS.some((k) => patch[k] !== undefined) && this.engine.status().phase === 'ready') this.requireEffects(f) // vfxpresets
    if (Object.keys(send).length > 0) await this.engine.set(send)
    this.push()
    return this.snapshot()
  }

  async refreshDevices(): Promise<VoiceFxSnapshot> {
    await this.engine.refreshDevices()
    return this.snapshot()
  }

  async refreshVoices(): Promise<VoiceFxSnapshot> {
    this.serviceError = null
    await this.engine.refreshVoices()
    return this.snapshot()
  }

  // vfxpresets: begin ---- presets, preview and the debug view -----------------------------------

  /** Choose a preset: every effect value is set to the preset's (live when the voice changer runs). */
  setPreset(id: VoiceFxPresetId): Promise<VoiceFxSnapshot> {
    return this.set({ ...VOICEFX_PRESETS[id] })
  }

  /** An engine without the "effects" feature plays only crackle and bass: refuse values it would not play. */
  private requireEffects(v: VoiceFxEffects): void {
    const st = this.engine.status()
    if (st.phase === 'ready' && needsEffectsEngine(v) && !st.features.includes('effects')) {
      throw new Error(t('audio.vfx.error.oldEngine', { version: st.version ?? '?' }))
    }
  }

  /**
   * noise: an engine without the "noise" feature (older than 1.3.0, or rnnoise did not load) cannot turn noise suppression on.
   * dfn: nor can one without "deepfilter" (older than 1.4.0, or its DLL did not load) use Strong: said plainly, never swapped for Standard.
   */
  private requireNoise(on: boolean, suppressor: VoiceFxSuppressor): void {
    const st = this.engine.status()
    if (!on || st.phase !== 'ready') return
    // dfn: begin
    if (suppressor === 'deepfilter') {
      if (st.features.includes('deepfilter')) return
      if (st.deepfilterError !== null) throw new Error(t('audio.vfx.error.dfnUnavailable', { message: st.deepfilterError }))
      throw new Error(t('audio.vfx.error.dfnOldEngine', { version: st.version ?? '?' }))
    }
    // dfn: end
    if (st.features.includes('noise')) return
    if (st.noiseError !== null) throw new Error(t('audio.vfx.error.noiseUnavailable', { message: st.noiseError }))
    throw new Error(t('audio.vfx.error.noiseOldEngine', { version: st.version ?? '?' }))
  }

  /** The preview sample: a short sentence in the app's language, spoken by the saved Speak voice (else the Windows default). */
  private sampleNow(): { text: string; voice: string | null; key: string } {
    const text = t('audio.vfx.preset.sample')
    const voice = this.store.get().ttsVoice
    return { text, voice, key: `${voice ?? ''}\u0000${text}` }
  }

  /** Have the engine speak the sample ahead of the first preview. A failure is logged; the preview itself then says why. */
  private prepareSample(): void {
    const st = this.engine.status()
    const s = this.sampleNow()
    if (st.phase !== 'ready' || !st.features.includes('preview') || this.sampleKey === s.key) return
    const onReady = (error: string | null): void => {
      if (error === null) {
        this.sampleKey = s.key
        this.push()
      } else {
        this.d.log(`voicefx: the preview sample could not be prepared: ${error}`)
      }
    }
    this.engine.once('sampleReady', onReady)
    this.engine.prepareSample({ text: s.text, voice: s.voice }).catch((err: unknown) => {
      this.engine.off('sampleReady', onReady)
      this.d.log(`voicefx: prepareSample failed: ${(err as Error).message}`)
    })
  }

  /** Play a preset on the sample, to the Windows default output only (the engine refuses when that is the cable). */
  async preview(id: VoiceFxPresetId): Promise<VoiceFxSnapshot> {
    this.serviceError = null
    try {
      await this.engine.ensure()
      if (this.engine.status().speaking) throw new Error(t('audio.vfx.error.ttsPlaying'))
      const s = this.sampleNow()
      await this.engine.preview({ text: s.text, voice: s.voice, effects: { ...VOICEFX_PRESETS[id] } })
      this.previewing = id
    } catch (err) {
      this.serviceError = (err as Error).message
      this.push()
      throw err
    }
    this.push()
    return this.snapshot()
  }

  async stopPreview(): Promise<VoiceFxSnapshot> {
    await this.engine.stopPreview()
    this.previewing = null
    this.push()
    return this.snapshot()
  }

  /** The Debug view: the engine's numbers and the last protocol lines. */
  async debug(): Promise<VoiceFxDebug> {
    const st = this.engine.status()
    return { version: st.version, features: st.features, stats: await this.engine.stats(), log: this.engine.protocolLog() }
  }
  // vfxpresets: end

  // ---- text-to-speech ------------------------------------------------------------------------

  async speak(text: string): Promise<VoiceFxSnapshot> {
    this.serviceError = null
    try {
      if (this.isRunning()) throw new Error(t('audio.vfx.error.changerRunning'))
      await this.engine.ensure()
      const f = this.store.get()
      const st = this.engine.status()
      if (f.ttsVoice !== null && st.voices !== null && !st.voices.some((v) => v.name === f.ttsVoice)) {
        throw new Error(t('audio.vfx.error.voiceMissing', { voice: f.ttsVoice }))
      }
      const output = resolveVoiceFxOutput(f.outputName, st.devices?.outputs ?? null)
      await this.engine.speak({ text, voice: f.ttsVoice, rate: f.ttsRate, output, hear: f.ttsHear })
    } catch (err) {
      this.serviceError = (err as Error).message
      this.push()
      throw err
    }
    this.push()
    return this.snapshot()
  }

  async stopSpeaking(): Promise<VoiceFxSnapshot> {
    await this.engine.stopSpeaking()
    return this.snapshot()
  }

  addPhrase(text: string): VoiceFxSnapshot {
    this.store.update((f) => {
      const next = addPhrase(f.phrases, text)
      if (next === null) throw new Error(t('audio.vfx.error.phrasesFull', { max: String(VOICEFX_MAX_PHRASES) }))
      return { ...f, phrases: next }
    })
    this.push()
    return this.snapshot()
  }

  removePhrase(text: string): VoiceFxSnapshot {
    this.store.update((f) => ({ ...f, phrases: removePhrase(f.phrases, text) }))
    this.push()
    return this.snapshot()
  }

  // ---- the hotkey ----------------------------------------------------------------------------

  /** The key this feature holds, for the other features' conflict checks. */
  ownHotkeysNamed(): AppHotkey[] {
    const k = this.store.get().hotkey
    return k === null ? [] : [{ name: t('audio.vfx.hotkeyName'), accelerator: k }]
  }

  /** Set or clear the start/stop key. Raises with the reason when the key is reserved or used. */
  setHotkey(accelerator: string | null): VoiceFxSnapshot {
    if (accelerator !== null) {
      const reason = checkAssignmentKey(accelerator, this.d.others())
      if (reason) throw new Error(reason)
    }
    this.store.update((f) => ({ ...f, hotkey: accelerator }))
    this.applyHotkey()
    this.push()
    return this.snapshot()
  }

  /** Register the key again. Call after anything that clears every global shortcut. */
  applyHotkey(): void {
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
    this.hotkeyProblem = null
    const key = this.store.get().hotkey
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
    if (this.d.registrar.register(key, () => this.toggle())) this.registeredKey = key
    else this.hotkeyProblem = t('audio.vfx.error.keyTaken', { key })
  }

  // ---- the file and shutting down ------------------------------------------------------------

  resetBroken(): VoiceFxSnapshot {
    this.store.resetBroken()
    this.applyHotkey()
    this.push()
    return this.snapshot()
  }

  async shutdown(): Promise<string[]> {
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
    return this.engine.shutdown()
  }
}

function notFound(loc: { tried: { path: string }[] }): string {
  return t('audio.vfx.error.engineNotFound', { paths: loc.tried.map((x) => x.path).join('; ') })
}
