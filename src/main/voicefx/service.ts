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
import { VoiceFxEngine, type VoiceFxEngineOptions } from './engine'
import { FakeVoiceFxChild } from './fake'

export const VOICEFX_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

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

  constructor(private readonly d: VoiceFxDeps) {
    this.store = VersionedStore.open(d.filePath, VOICEFX_SPEC)
    const fake = d.safeMode && !d.spawn
    this.engine = new VoiceFxEngine({
      ...d.engine,
      log: (line) => d.log(line),
      launch: () => this.launchSpec(),
      ...(fake ? { spawn: () => new FakeVoiceFxChild(), killTree: null } : d.spawn ? { spawn: d.spawn } : {})
    })
    this.engine.on('status', () => this.push())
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
      output: resolveVoiceFxOutput(file.outputName, e.devices?.outputs ?? null),
      devices: e.devices,
      voices: e.voices,
      error: this.serviceError ?? e.error ?? missing,
      engine,
      engineVersion: e.version,
      hotkeyProblem: this.hotkeyProblem,
      safeMode: this.d.safeMode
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
      this.engine.ensure().catch((err: unknown) => {
        this.d.log(`voicefx: engine not started when the tab opened: ${(err as Error).message}`)
        this.push()
      })
    }
    return this.snapshot()
  }

  private launchSpec(): LaunchSpec {
    if (this.d.safeMode) return { command: 'fake-vizor-voice-engine', args: [] }
    const loc = this.locate()
    if (loc.path === null) throw new Error(notFound(loc))
    return { command: loc.path, args: [] }
  }

  // ---- the voice changer ----------------------------------------------------------------------

  async start(): Promise<VoiceFxSnapshot> {
    this.serviceError = null
    try {
      if (this.d.micRunning()) throw new Error(t('audio.vfx.error.micRunning'))
      await this.engine.ensure()
      const st = this.engine.status()
      if (st.speaking) throw new Error(t('audio.vfx.error.ttsPlaying'))
      const f = this.store.get()
      const output = resolveVoiceFxOutput(f.outputName, st.devices?.outputs ?? null)
      if (f.inputName === null || output === null) throw new Error(t('audio.vfx.error.pickDevices'))
      await this.engine.start(f.inputName, output, { crackle: f.crackle, bass: f.bass, monitorVolume: f.monitorVolume })
    } catch (err) {
      this.serviceError = (err as Error).message
      this.push()
      throw err
    }
    this.push()
    return this.snapshot()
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
    this.store.update((f) => ({ ...f, ...patch }))
    const send: { crackle?: number; bass?: number; monitorVolume?: number } = {}
    if (patch.crackle !== undefined) send.crackle = patch.crackle
    if (patch.bass !== undefined) send.bass = patch.bass
    if (patch.monitorVolume !== undefined) send.monitorVolume = patch.monitorVolume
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
