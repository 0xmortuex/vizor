/**
 * Clean up teammates (Audio page, Voice changer tab), behind the IPC channels teammates:*. Owns
 * teammates.json and its own vizor-voice-engine process (the voice changer's exe, a second process), so
 * the incoming path and the voice changer never share a process: one cannot hold up or crash the other.
 *
 * Vizor never changes a Windows or Discord setting here. It finds the second cable (shared/teammates.ts),
 * tells the user what to choose in Discord, and runs: cable recording end -> suppressor -> output.
 * A missing cable, a missing saved device or an engine that cannot do it is said plainly; nothing is
 * quietly swapped. Everything that touches the system is injected; tests and safe mode use the fake engine.
 */
import {
  createDefaultTeammatesFile,
  TEAMMATES_FEATURE,
  TEAMMATES_FILE_VERSION,
  teammatesFileSchema,
  teammatesSetup,
  type TeammatesFile,
  type TeammatesPatch,
  type TeammatesSetup,
  type TeammatesSnapshot,
  type TeammatesSuppressor
} from '../../shared/teammates'
import type { EngineChild, LaunchSpec } from '../mic/engine-manager'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'
import { VoiceFxEngine, type VoiceFxEngineOptions } from '../voicefx/engine'
import { FakeVoiceFxChild } from '../voicefx/fake'

export const TEAMMATES_SPEC: VersionedFileSpec<TeammatesFile> = {
  label: 'teammates.json',
  version: TEAMMATES_FILE_VERSION,
  schema: teammatesFileSchema,
  migrations: {},
  createDefault: createDefaultTeammatesFile
}

export interface TeammatesDeps {
  filePath: string
  /** Safe mode: the in-process fake engine; no audio device is opened. */
  safeMode: boolean
  /** What to spawn: the voice changer's engine exe (its setting, then the usual places). May throw why there is none. */
  launch: () => LaunchSpec
  log: (line: string) => void
  push: (snapshot: TeammatesSnapshot) => void
  /** Replace the process launcher (tests). Safe mode always uses the fake engine. */
  spawn?: (spec: LaunchSpec) => EngineChild
  /** Safe mode: which second cable the fake engine lists (default Hi-Fi Cable). */
  fakeCable?: 'hifi' | 'ab' | 'none'
  engine?: Partial<Omit<VoiceFxEngineOptions, 'launch' | 'log' | 'spawn' | 'loadVoices'>>
  /** How often the level and latency are read while the card is open and the path runs. */
  pollMs?: number
}

export class TeammatesService {
  private readonly store: VersionedStore<TeammatesFile>
  readonly engine: VoiceFxEngine
  private serviceError: string | null = null
  private subscribed = false
  private poll: NodeJS.Timeout | null = null

  constructor(private readonly d: TeammatesDeps) {
    this.store = VersionedStore.open(d.filePath, TEAMMATES_SPEC)
    const fake = d.safeMode && !d.spawn
    this.engine = new VoiceFxEngine({
      ...d.engine,
      loadVoices: false,
      log: (line) => d.log(`teammates: ${line}`),
      launch: () => (d.safeMode ? { command: 'fake-vizor-voice-engine', args: [] } : d.launch()),
      ...(fake ? { spawn: () => new FakeVoiceFxChild({ teammateCable: d.fakeCable ?? 'hifi' }), killTree: null } : d.spawn ? { spawn: d.spawn } : {})
    })
    this.engine.on('status', () => {
      this.syncPoll()
      this.push()
    })
    this.engine.on('incoming', (st) => {
      if (!st.running && st.error !== null) {
        this.serviceError = t('audio.mate.error.stopped', { message: st.error })
        this.d.log(`teammates: the pipeline stopped by itself: ${st.error}`)
      }
      this.push()
    })
  }

  // ---- state ---------------------------------------------------------------------------------

  private setup(): TeammatesSetup {
    return teammatesSetup(this.engine.status().devices, this.store.get())
  }

  snapshot(): TeammatesSnapshot {
    const e = this.engine.status()
    const ready = e.phase === 'ready'
    return {
      file: this.store.get(),
      loadError: this.store.loadError,
      phase: e.phase,
      running: e.incoming?.running ?? false,
      setup: this.setup(),
      engine: e.incoming,
      engineVersion: e.version,
      supported: ready ? e.features.includes(TEAMMATES_FEATURE) : null,
      canStandard: ready && e.features.includes('noise'),
      canStrong: ready && e.features.includes('deepfilter'),
      error: this.serviceError ?? e.error,
      safeMode: this.d.safeMode
    }
  }

  private push(): void {
    this.d.push(this.snapshot())
  }

  isRunning(): boolean {
    return this.engine.status().incoming?.running ?? false
  }

  /** The card opened (true) or closed. Opening starts this feature's engine (no audio) so the device list is real. */
  subscribe(on: boolean): TeammatesSnapshot {
    this.subscribed = on
    this.syncPoll()
    if (on && this.engine.status().phase === 'idle') {
      this.engine.ensure().catch((err: unknown) => {
        this.d.log(`teammates: engine not started when the card opened: ${(err as Error).message}`)
        this.push()
      })
    }
    return this.snapshot()
  }

  /** Level and latency once a second while someone looks and the path runs. */
  private syncPoll(): void {
    const want = this.subscribed && this.isRunning()
    if (want && this.poll === null) {
      this.poll = setInterval(() => {
        this.engine.incomingStatus().then(
          () => this.push(),
          (err: unknown) => this.d.log(`teammates: status failed: ${(err as Error).message}`)
        )
      }, this.d.pollMs ?? 1000)
      this.poll.unref()
    } else if (!want && this.poll !== null) {
      clearInterval(this.poll)
      this.poll = null
    }
  }

  // ---- on, off and the settings ---------------------------------------------------------------

  /** Turn it on (start the path; saved as on only once it runs) or off (stop it; saved as off). */
  async setEnabled(on: boolean): Promise<TeammatesSnapshot> {
    this.serviceError = null
    try {
      if (on) {
        await this.run()
        this.store.update((f) => ({ ...f, enabled: true }))
      } else {
        this.store.update((f) => ({ ...f, enabled: false }))
        await this.engine.incomingStop()
      }
    } catch (err) {
      this.serviceError = (err as Error).message
      this.push()
      throw err
    }
    this.push()
    return this.snapshot()
  }

  /** At app start: carry on when it was on. A failure is shown on the card and logged; it stays on to try again next time. */
  async init(): Promise<void> {
    if (!this.store.get().enabled) return
    try {
      await this.run()
    } catch (err) {
      this.serviceError = t('audio.mate.error.autostart', { message: (err as Error).message })
      this.d.log(`teammates: not started with Vizor: ${(err as Error).message}`)
    }
    this.push()
  }

  async set(patch: TeammatesPatch): Promise<TeammatesSnapshot> {
    this.serviceError = null
    try {
      if (patch.suppressor !== undefined) this.requireSuppressor(patch.suppressor)
      const before = this.store.get()
      const f = this.store.update((cur) => ({ ...cur, ...patch }))
      const devicesChanged = f.inputName !== before.inputName || f.outputName !== before.outputName
      if (this.isRunning() && devicesChanged) await this.run()
      else if (patch.suppressor !== undefined && patch.suppressor !== before.suppressor) await this.engine.incomingSet(patch.suppressor)
    } catch (err) {
      this.serviceError = (err as Error).message
      this.push()
      throw err
    }
    this.push()
    return this.snapshot()
  }

  async refreshDevices(): Promise<TeammatesSnapshot> {
    this.serviceError = null
    await this.engine.refreshDevices()
    return this.snapshot()
  }

  async resetBroken(): Promise<TeammatesSnapshot> {
    this.store.resetBroken()
    this.serviceError = null
    await this.init()
    this.push()
    return this.snapshot()
  }

  /** Start (or restart with the saved devices): refuses with the reason when anything is missing. */
  private async run(): Promise<void> {
    await this.engine.ensure()
    const st = this.engine.status()
    if (!st.features.includes(TEAMMATES_FEATURE)) throw new Error(t('audio.mate.error.oldEngine', { version: st.version ?? '?' }))
    await this.engine.refreshDevices() // a cable installed since the engine started is listed now
    const f = this.store.get()
    const s = this.setup()
    if (s.state !== 'ready' || s.cable === null || s.output === null) throw new Error(setupProblem(s))
    this.requireSuppressor(f.suppressor)
    await this.engine.incomingStart({ input: s.cable.recording, output: s.output, suppressor: f.suppressor })
    this.syncPoll()
  }

  /** Standard needs the engine's "noise", Strong its "deepfilter": said plainly, never swapped for the other. */
  private requireSuppressor(s: TeammatesSuppressor): void {
    const st = this.engine.status()
    if (st.phase !== 'ready' || s === 'off') return
    if (s === 'deepfilter' && !st.features.includes('deepfilter')) {
      throw new Error(st.deepfilterError !== null ? t('audio.vfx.error.dfnUnavailable', { message: st.deepfilterError }) : t('audio.vfx.error.dfnOldEngine', { version: st.version ?? '?' }))
    }
    if (s === 'rnnoise' && !st.features.includes('noise')) {
      throw new Error(st.noiseError !== null ? t('audio.vfx.error.noiseUnavailable', { message: st.noiseError }) : t('audio.vfx.error.noiseOldEngine', { version: st.version ?? '?' }))
    }
  }

  async shutdown(): Promise<string[]> {
    this.subscribed = false
    if (this.poll !== null) clearInterval(this.poll)
    this.poll = null
    return this.engine.shutdown()
  }
}

/** The sentence for a setup that cannot start. */
export function setupProblem(s: TeammatesSetup): string {
  switch (s.state) {
    case 'unknown':
      return t('audio.mate.error.noDevices')
    case 'noCable':
      return t('audio.mate.error.noCable')
    case 'cableMissing':
      return t('audio.mate.error.cableMissing', { name: s.missing ?? '?' })
    case 'noOutput':
      return t('audio.mate.error.noOutput')
    case 'outputMissing':
      return t('audio.mate.error.outputMissing', { name: s.missing ?? '?' })
    case 'ready':
      return t('audio.mate.error.didNotStart')
  }
}
