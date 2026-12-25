/**
 * The Microphone feature, behind the IPC channels mic:*. Glue between the
 * engine manager, mic.json, the conflict check and the page. Everything that
 * touches the system is injected, so the tests run it against a fake engine.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  applyMicPatch,
  applyMicPreset,
  MIC_BOOL_KEYS,
  MIC_ENGINE_FILE,
  MIC_FILE,
  MIC_NAME_KEYS,
  MIC_NUMERIC_KEYS,
  MIC_PRESET_NAMES,
  MIC_PRESET_VALUES,
  type MicAppOptions,
  type MicConflict,
  type MicImportResult,
  type MicMissingDevice,
  type MicMeters,
  type MicPresetName,
  type MicSettings,
  type MicSettingsPatch,
  type MicSnapshot,
  type MicStatus
} from '../../shared/mic'
import { DEFAULT_IMPORT_FILE, describeConflict, engineHashWarning, findMicConflicts, hashFileSha256, locateEngine } from './discovery'
import { EngineManager, type EngineManagerOptions, type EngineChild, type LaunchSpec } from './engine-manager'
import { analyseMicTest, type MicTestFrame, type MicTestResult } from '../../shared/audio-test'
import type { MicDucker } from '../../shared/audio-duck'
import type { EngineClamp } from './protocol'
import { MicStore, readMicboostSettings, writeEngineSettingsFile, type ParsedImport } from './mic-store'
import { buildMicTrayItems, type MicTrayActions } from './tray-items'
import { InputWatch } from './input-watch'
import { parsePaOpenFailure, plainOpenError, type MicDocProblemKind } from '../../shared/micdoc' // micdoc
import type { MenuItemConstructorOptions } from 'electron'
import { t } from '../i18n'

export interface MicServiceDeps {
  dataDir: string
  safeMode: boolean
  /** The folder that holds engine\micboost-engine.exe in an install. */
  resourcesDir: string
  homeDir: string
  /** The Node binary for a script engine's LaunchSpec (safe mode and tests only; the app runs scripts in a utility process, see spawn). */
  execPath: string
  ownPids: ReadonlySet<number>
  log: (line: string) => void
  listProcesses: () => Promise<{ pid: number; name: string }[]>
  processPaths: (pids: readonly number[]) => Promise<Map<number, string | null>>
  pushState: (snapshot: MicSnapshot) => void
  pushMeters: (meters: MicMeters) => void
  browse: (kind: 'import' | 'engine') => Promise<string | null>
  exists?: (p: string) => boolean
  hashFile?: (p: string) => Promise<string>
  readImport?: (file: string, base: MicSettings) => ParsedImport
  spawn?: (spec: LaunchSpec) => EngineChild
  manager?: Partial<Omit<EngineManagerOptions, 'launch' | 'log' | 'spawn'>>
  /** The tray should rebuild its menu. */
  trayChanged?: () => void
  /** How often the start at app start looks again for a device that was not there. Default 5 s. */
  autoStartRetryMs?: number
  /**
   * Running with an input level that has not changed at all for this long: the stream is restarted
   * once (see InputWatch). Default 10 s; 0 turns the check off.
   */
  noInputMs?: number
  /** The clock for the no-input check (tests). Default Date.now. */
  now?: () => number
  /** voicefx: another feature of this app sending to the cable right now, as a sentence; null when none. */
  cableBusy?: () => string | null
  /** micdoc: Windows would not open the microphone, or it stays silent after the no-input restarts (null: it works again). */
  inputTrouble?: (p: { kind: MicDocProblemKind; device: string; detail: string } | null) => void
}

const SCRIPT_ENGINE = /\.(mjs|cjs|js)$/i

/** Start refused because another micboost process holds the cable. Recognised by its class, never by its (translated) text. */
export class MicConflictError extends Error {
  override name = 'MicConflictError'
}

/** Start refused because a chosen device is not in the engine's fresh device list. Nothing else is picked by itself. */
export class MicDeviceMissingError extends Error {
  override name = 'MicDeviceMissingError'
  constructor(readonly device: MicMissingDevice) {
    super(device.role === 'input' ? (device.name === '' ? t('mic.error.inputNone') : t('mic.error.inputMissing', { device: device.name })) : t('mic.error.outputMissing', { device: device.name }))
  }
}

/** PortAudio's "Illegal combination of I/O devices": a stale device list after Windows re-created a device (or two audio systems). */
const PA_ILLEGAL_COMBINATION = /PaErrorCode -9993|Illegal combination of I\/O devices/i

/**
 * How long after a no-input restart the next one may come while the input stays dead; the last one repeats. Long in the
 * end: a headset that is switched off can stay silent for hours, and its open stream carried sound again by itself (2026-12-23).
 */
export const NO_INPUT_RETRY_MS = [30_000, 60_000, 120_000, 300_000] as const

export class MicService {
  readonly store: MicStore
  readonly manager: EngineManager
  readonly engineSettingsPath: string
  private conflict: MicConflict | null = null
  private serviceError: string | null = null
  /** The service error is about a conflict (directly or from a background start), so a cleared conflict clears it. */
  private serviceErrorIsConflict = false
  private clamped: EngineClamp[] = []
  /** The windows (webContents ids) that want meters; meters are sent while there is any. */
  private readonly subscribers = new Set<number>()
  private conflictCheckedOnce = false
  private hashWarning: { path: string; text: string | null } | null = null
  private hashing: string | null = null
  /** The "duck while a sound plays" ramp, when the Audio hub connected one. */
  private ducker: MicDucker | null = null
  /** Set while the start at app start waits for a device that was not there (see autoStart). */
  private autoStartWaiting = false
  private autoStartTimer: NodeJS.Timeout | null = null
  private autoStartWaitLogged = false
  /** The no-input check (see InputWatch): restarts while the input stays dead, spaced out (NO_INPUT_RETRY_MS). */
  private readonly inputWatch: InputWatch
  private watching = false
  /** The input has been dead since the last restart (or the start); cleared by real sound. */
  private noInputSilent = false
  private noInputAttempts = 0
  /** Where the wait for the next restart is in NO_INPUT_RETRY_MS. */
  private noInputStep = 0
  private lastNoInputRestartAt = 0
  private noInputRestarting = false
  /** Something the app did by itself that the page should say (not an error). Cleared by Stop. */
  private notice: { kind: 'restarted' | 'stillSilent'; text: string } | null = null
  /** The device the last refused start could not find (see missingDevice). Cleared by a start that worked and by Stop. */
  private startMissing: MicMissingDevice | null = null
  /** The loudest input and output level per second, last 10 seconds, for the Start/Stop log lines. */
  private recent: { second: number; mic: number; out: number }[] = []

  constructor(private readonly deps: MicServiceDeps) {
    this.inputWatch = new InputWatch(deps.noInputMs ?? 10000)
    this.engineSettingsPath = path.join(deps.dataDir, MIC_ENGINE_FILE)
    this.store = MicStore.open(path.join(deps.dataDir, MIC_FILE))
    this.manager = new EngineManager({
      ...deps.manager,
      log: (line) => deps.log(line),
      launch: () => this.launchSpec(),
      ...(deps.spawn ? { spawn: deps.spawn } : {})
    })
    this.manager.on('status', (st) => {
      if (!st.running) this.watching = false // the next stream is watched from its own start
      this.push()
    })
    this.manager.on('settings', (settings, clamped) => {
      this.clamped = clamped
      // While the microphone is lowered for a sound, the engine's echo carries the lowered number;
      // the app's file must keep the real one.
      this.store.setSettings(this.ducker ? this.ducker.overlay(settings) : settings)
      this.push()
    })
    this.manager.on('meters', (m) => {
      this.noteLevels(m)
      this.watchInput(m)
      if (this.subscribers.size > 0) deps.pushMeters(m)
    })
  }

  // ---- state -----------------------------------------------------------------

  private locate(): ReturnType<typeof locateEngine> {
    return locateEngine({
      setting: this.store.get().app.enginePath,
      resourcesDir: this.deps.resourcesDir,
      homeDir: this.deps.homeDir,
      exists: this.deps.exists ?? ((p) => fs.existsSync(p))
    })
  }

  status(): MicStatus {
    const m = this.manager.status()
    const engine = this.locate()
    const settingNote =
      engine.tried[0]?.source === 'setting' && !engine.tried[0].exists ? t('mic.error.engineFileMissing', { path: engine.tried[0].path }) : null
    return {
      phase: m.phase,
      running: m.running,
      monitoring: m.monitoring,
      error: this.plainEngineError(m.error) ?? this.serviceError ?? (engine.path === null ? engineNotFoundMessage(engine) : settingNote), // micdoc: plain words for a PortAudio failure
      engineVersion: m.version,
      restarts: m.restarts,
      devices: m.devices,
      conflict: this.conflict,
      safeMode: this.deps.safeMode,
      engine,
      engineWarning: this.hashWarning !== null && this.hashWarning.path === engine.path ? this.hashWarning.text : null,
      notice: this.notice?.text ?? null,
      missingDevice: this.missingDevice(m.devices)
    }
  }

  /** The device a refused start named, while it is still the chosen one and still not listed. */
  private missingDevice(devices: { inputs: string[]; outputs: string[] } | null): MicMissingDevice | null {
    const miss = this.startMissing
    if (miss === null) return null
    const settings = this.store.get().settings
    if ((miss.role === 'input' ? settings.input_name : settings.output_name) !== miss.name) return null // another one was picked
    if (devices !== null && (miss.role === 'input' ? devices.inputs : devices.outputs).includes(miss.name)) return null // back (after a Refresh)
    return miss
  }

  snapshot(): MicSnapshot {
    const file = this.store.get()
    return {
      status: this.status(),
      settings: file.settings,
      app: file.app,
      extraKeys: Object.keys(file.extra),
      clamped: this.clamped,
      engineSettingsPath: this.engineSettingsPath
    }
  }

  private push(): void {
    this.deps.pushState(this.snapshot())
    this.deps.trayChanged?.()
  }

  subscribe(on: boolean, id: number): MicSnapshot {
    if (on) {
      this.subscribers.add(id)
      void this.warmUp()
    } else this.subscribers.delete(id)
    return this.snapshot()
  }

  /** A subscribed window went away (closed, crashed, reloaded): it no longer wants meters. */
  dropSubscriber(id: number): void {
    this.subscribers.delete(id)
  }

  /** Compare the engine exe with the build this page was tested with. Warns; never blocks. Script engines are skipped. */
  private async checkHash(): Promise<void> {
    const p = this.locate().path
    if (p === null || SCRIPT_ENGINE.test(p) || this.hashing === p || this.hashWarning?.path === p) return
    this.hashing = p
    try {
      const sha = await (this.deps.hashFile ?? hashFileSha256)(p)
      this.hashWarning = { path: p, text: engineHashWarning(p, sha) }
      if (this.hashWarning.text) this.deps.log(`mic: ${this.hashWarning.text}`)
    } catch (err) {
      this.deps.log(`mic: could not check the engine file: ${(err as Error).message}`)
    } finally {
      this.hashing = null
    }
    this.push()
  }

  /** Opening the page starts an idle engine (no audio) so the device lists are real. */
  private async warmUp(): Promise<void> {
    void this.checkHash()
    try {
      if (this.manager.status().phase !== 'idle') {
        if (!this.conflictCheckedOnce) await this.checkConflict()
        return
      }
      await this.ensureAllowed()
      await this.manager.ensure()
    } catch (err) {
      this.deps.log(`mic: engine not started when the page opened: ${(err as Error).message}`)
      this.push()
    }
  }

  // ---- launching -------------------------------------------------------------

  private launchSpec(): LaunchSpec {
    const loc = this.locate()
    if (loc.path === null) throw new Error(engineNotFoundMessage(loc))
    this.store.flush()
    writeEngineSettingsFile(this.engineSettingsPath, this.store.get().settings)
    const args = ['--settings', this.engineSettingsPath]
    const env: NodeJS.ProcessEnv = { ...process.env }
    // Safe mode never opens a real audio device: the engine's own synthetic microphone is used.
    if (this.deps.safeMode) env['MICBOOST_FAKE_AUDIO'] = '1'
    if (SCRIPT_ENGINE.test(loc.path)) {
      if (!this.deps.safeMode) throw new Error(t('mic.error.script', { path: loc.path }))
      return { command: this.deps.execPath, args: [loc.path, ...args], env, script: true }
    }
    return { command: loc.path, args, env }
  }

  /** Refuse (with a plain explanation) when another micboost process would share the cable. Safe mode only reports. */
  private async ensureAllowed(): Promise<void> {
    // Names first (fast, on every Start); the slower path lookup only when there is something to report.
    let c = await this.checkConflict(false)
    if (c.processes.length > 0) c = await this.checkConflict(true)
    if (c.processes.length > 0 && !this.deps.safeMode) {
      this.serviceError = describeConflict(c)
      this.serviceErrorIsConflict = true
      this.push()
      throw new MicConflictError(this.serviceError)
    }
    this.serviceError = null
    this.serviceErrorIsConflict = false
  }

  async checkConflict(withPaths = true): Promise<MicConflict> {
    const c = await findMicConflicts({
      list: this.deps.listProcesses,
      paths: this.deps.processPaths,
      ownPids: this.deps.ownPids,
      engineAlive: this.manager.alive,
      withPaths
    })
    this.conflict = c
    this.conflictCheckedOnce = true
    if (c.processes.length === 0 && this.serviceError !== null && this.serviceErrorIsConflict) {
      this.serviceError = null
      this.serviceErrorIsConflict = false
    }
    this.push()
    return c
  }

  // ---- commands --------------------------------------------------------------

  async start(): Promise<void> {
    const busy = this.deps.cableBusy?.() ?? null // voicefx: the voice changer also writes to the cable
    if (busy !== null) throw new Error(busy)
    void this.checkHash()
    await this.ensureAllowed()
    // Already running: the engine answers for itself; a re-scan is not possible with a stream open.
    if (this.manager.status().running) {
      await this.manager.start()
      return
    }
    // The engine keeps the device list it read when it last looked. A USB headset that Windows removed
    // and re-added since then makes a start on that list fail with PaErrorCode -9993, so every start
    // re-scans first (as the no-input restart does) and checks the chosen devices by name.
    await this.refreshAndResolve()
    try {
      await this.manager.start()
    } catch (err) {
      const message = (err as Error).message
      if (!PA_ILLEGAL_COMBINATION.test(message)) throw this.openError(err) // micdoc: plain words, and the endpoint check
      // One retry by design: a device may have been re-created between the re-scan and the start.
      this.deps.log(`mic: start failed with PaErrorCode -9993 (${message}); refreshing the device list and trying once more`)
      await this.refreshAndResolve()
      try {
        await this.manager.start()
      } catch (again) {
        this.deps.log(`mic: the second start after a device refresh failed too: ${(again as Error).message}`)
        throw again
      }
      this.deps.log('mic: started on the second try, after a device refresh')
    }
    this.deps.log(`mic: started (input ${String(this.store.get().settings.input_name)}, output ${String(this.store.get().settings.output_name)})`)
    this.deps.inputTrouble?.(null) // micdoc: the mic opened
    if (this.startMissing !== null) {
      this.startMissing = null
      this.push()
    }
  }

  // micdoc: begin
  /** A PortAudio open failure (other than -9993) in plain words; the raw text is logged and handed to the endpoint check. Any other error comes back as it is. */
  private openError(err: unknown): unknown {
    const raw = (err as Error).message
    const failure = parsePaOpenFailure(raw)
    const { input_name, output_name } = this.store.get().settings
    const plain = failure === null ? null : plainOpenError(raw, { input: input_name, output: output_name }, t)
    if (failure === null || plain === null) return err
    this.deps.log(`mic: start failed: ${raw}`)
    if (failure.side !== 'output' && input_name !== null) this.deps.inputTrouble?.({ kind: 'openFailed', device: input_name, detail: raw })
    return new Error(plain, { cause: err })
  }

  /** The engine's own error text with a PortAudio open failure said plainly (null stays null). */
  private plainEngineError(raw: string | null): string | null {
    if (raw === null) return null
    const { input_name, output_name } = this.store.get().settings
    return plainOpenError(raw, { input: input_name, output: output_name }, t) ?? raw
  }
  // micdoc: end

  private noteLevels(m: MicMeters): void {
    const second = Math.floor((this.deps.now ?? Date.now)() / 1000)
    const last = this.recent[this.recent.length - 1]
    if (last && last.second === second) {
      last.mic = Math.max(last.mic, m.mic_db)
      last.out = Math.max(last.out, m.out_db)
      return
    }
    this.recent.push({ second, mic: m.mic_db, out: m.out_db })
    this.recent = this.recent.filter((r) => r.second > second - 10)
  }

  /** "input max -23.4 dB, output max -18.0 dB in the last 10 s", or a note that no meters came. */
  private recentLevels(): string {
    const second = Math.floor((this.deps.now ?? Date.now)() / 1000)
    const rows = this.recent.filter((r) => r.second > second - 10)
    if (rows.length === 0) return 'no level readings from the engine in the last 10 s'
    const mic = Math.max(...rows.map((r) => r.mic))
    const out = Math.max(...rows.map((r) => r.out))
    return `input max ${mic.toFixed(1)} dB, output max ${out.toFixed(1)} dB in the last 10 s`
  }

  /**
   * Re-scan the engine's devices and look the chosen microphone and "Send to" device up by name.
   * A missing one is named in the error and kept for the page, which offers to pick another; nothing
   * is switched to a different device by itself.
   */
  private async refreshAndResolve(): Promise<void> {
    const devices = await this.manager.devicesList(true)
    const { input_name, output_name } = this.store.get().settings
    let missing: MicMissingDevice | null = null
    if (input_name !== null && !devices.inputs.includes(input_name)) missing = { role: 'input', name: input_name }
    else if (output_name !== null && !devices.outputs.includes(output_name)) missing = { role: 'output', name: output_name }
    if (missing === null) return
    this.startMissing = missing
    this.deps.log(`mic: not started: the chosen ${missing.role} device "${missing.name}" is not in the refreshed device list`)
    this.push()
    throw new MicDeviceMissingError(missing)
  }

  async stop(): Promise<void> {
    this.deps.log(`mic: stopped (${this.recentLevels()})`)
    this.cancelAutoStartWait() // an explicit Stop also ends the wait for a device at app start
    this.notice = null // the user took over: what the app did by itself is no longer news
    this.noInputSilent = false
    this.noInputAttempts = 0
    this.startMissing = null
    await this.manager.stop()
    this.store.flush()
  }

  /** Connect the ducking ramp: settings echoes are corrected through it and the app's own changes re-base it. */
  attachDucker(ducker: MicDucker): void {
    this.ducker = ducker
  }

  async setPreset(name: MicPresetName): Promise<void> {
    if (!(MIC_PRESET_NAMES as readonly string[]).includes(name)) throw new Error(`unknown preset "${name}"`)
    const before = this.store.get().settings
    this.store.setSettings(applyMicPreset(before, name))
    this.ducker?.rebase()
    this.push()
    const phase = this.manager.status().phase
    if (phase === 'ready' || phase === 'starting') {
      try {
        await this.manager.ensure()
        await this.manager.preset(name)
        this.ducker?.reapply() // a sound may still be playing: lower the new level again
      } catch (err) {
        this.store.setSettings(before)
        this.push()
        throw err
      }
    }
  }

  async set(patch: MicSettingsPatch): Promise<void> {
    const before = this.store.get().settings
    this.store.setSettings(applyMicPatch(before, patch))
    this.ducker?.rebase()
    this.push()
    const phase = this.manager.status().phase
    if (phase === 'ready' || phase === 'starting') {
      try {
        await this.manager.ensure()
        await this.manager.set(patch)
        this.ducker?.reapply() // a sound may still be playing: lower the new level again
      } catch (err) {
        this.store.setSettings(before)
        this.push()
        throw err
      }
    }
  }

  async monitor(on: boolean): Promise<void> {
    if (on && !this.manager.status().running) throw new Error(t('mic.error.startFirst'))
    await this.manager.monitor(on)
  }

  async refreshDevices(): Promise<void> {
    await this.ensureAllowed()
    await this.manager.devicesList(true)
  }

  saveApp(patch: Partial<MicAppOptions>): MicSnapshot {
    this.store.setApp(patch)
    this.push()
    return this.snapshot()
  }

  /**
   * Put a whole earlier settings object back (a game's preset ending). Stored first, then sent: the
   * numbers through `set`, then the preset name when it was one of the five, so the engine reads
   * "Clear" again and not "Custom". Does nothing to the engine while it is not up.
   */
  async restoreSettings(saved: MicSettings): Promise<void> {
    this.store.setSettings(saved)
    this.ducker?.rebase()
    this.push()
    const phase = this.manager.status().phase
    if (phase !== 'ready' && phase !== 'starting') return
    await this.manager.ensure()
    await this.manager.set(sendableSettings(saved))
    if ((MIC_PRESET_NAMES as readonly string[]).includes(saved.preset)) await this.manager.preset(saved.preset)
    this.ducker?.reapply()
  }

  /**
   * "Test my mic": reads the engine's level meters for a few seconds and gives a verdict. When the
   * microphone is stopped, it is started for the test and stopped again; nothing is recorded.
   */
  async testMic(durationMs = 5000, now: () => number = Date.now): Promise<MicTestResult> {
    const wasRunning = this.manager.status().running
    if (!wasRunning) await this.start()
    const frames: MicTestFrame[] = []
    const onMeters = (m: MicMeters): void => {
      frames.push({ micDb: m.mic_db, micPeakDb: m.mic_peak_db, roomFloorDb: m.room_floor_db, talking: m.talking, clipped: m.clipped })
    }
    this.manager.on('meters', onMeters)
    try {
      const end = now() + durationMs
      while (now() < end) await new Promise((r) => setTimeout(r, 50))
    } finally {
      this.manager.off('meters', onMeters)
      if (!wasRunning) await this.stop().catch((err: unknown) => this.deps.log(`mic: could not stop the microphone after the test: ${(err as Error).message}`))
    }
    return analyseMicTest(frames, t)
  }

  async importFrom(file: string | null): Promise<MicImportResult> {
    const source = file ?? this.store.get().app.importPath ?? DEFAULT_IMPORT_FILE(this.deps.homeDir)
    const read = this.deps.readImport ?? readMicboostSettings
    const parsed = read(source, this.store.get().settings) // read only; throws MicImportError with the reason
    this.store.replaceImported(parsed.settings, parsed.extra, source)
    this.ducker?.rebase()
    this.clamped = []
    this.push()
    const phase = this.manager.status().phase
    if (phase === 'ready' || phase === 'starting') {
      await this.manager.ensure()
      await this.manager.set(sendableSettings(parsed.settings))
      const named = parsed.settings.preset
      const values = (MIC_PRESET_VALUES as Record<string, Partial<MicSettings> | undefined>)[named]
      if (values && Object.entries(values).every(([k, v]) => (parsed.settings as unknown as Record<string, unknown>)[k] === v)) {
        await this.manager.preset(named)
      }
      this.ducker?.reapply()
    }
    return { path: source, ...parsed.result }
  }

  browse(kind: 'import' | 'engine'): Promise<string | null> {
    return this.deps.browse(kind)
  }

  // ---- tray ------------------------------------------------------------------

  trayItems(): MenuItemConstructorOptions[] {
    const actions: MicTrayActions = {
      start: () => void this.start().catch((e: unknown) => this.reportBackground('start', e)),
      stop: () => void this.stop().catch((e: unknown) => this.reportBackground('stop', e)),
      setPreset: (name) => void this.setPreset(name).catch((e: unknown) => this.reportBackground('preset', e))
    }
    return buildMicTrayItems({ status: this.status(), preset: this.store.get().settings.preset }, actions)
  }

  private reportBackground(what: 'start' | 'stop' | 'preset' | 'autoStart' | 'restart', err: unknown): void {
    const message = (err as Error).message
    if (err instanceof MicDeviceMissingError) {
      // shown by status.missingDevice (named, with a picker); a second copy as a generic problem would linger after a new pick
      this.deps.log(`mic: ${what} failed: ${message}`)
      this.push()
      return
    }
    this.serviceError = t('mic.error.background', { action: t(`mic.action.${what}`), message })
    this.serviceErrorIsConflict = err instanceof MicConflictError
    this.deps.log(`mic: ${what} failed: ${message}`)
    this.push()
  }

  // ---- lifecycle -------------------------------------------------------------

  /**
   * At app start, when the option is on. Failures are shown on the page; they never stop the app.
   * When the start fails because the microphone or the cable is not plugged in yet (a wireless
   * dongle that is still elsewhere), the service keeps looking and starts once they are there.
   */
  autoStart(): void {
    if (!this.store.get().app.startProcessing) return
    const { input_name, output_name } = this.store.get().settings
    void this.start()
      .then(() => this.deps.log(`mic: started at app start (input ${String(input_name)}, output ${String(output_name)})`))
      .catch((e: unknown) => {
        this.reportBackground('autoStart', e)
        this.autoStartWaiting = true
        this.scheduleAutoStartCheck()
      })
  }

  private scheduleAutoStartCheck(): void {
    this.autoStartTimer = setTimeout(() => {
      this.autoStartTimer = null
      void this.startWhenDevicesAppear().catch((e: unknown) => {
        this.autoStartWaiting = false
        this.reportBackground('autoStart', e)
      })
    }, this.deps.autoStartRetryMs ?? 5000)
    this.autoStartTimer.unref()
  }

  private cancelAutoStartWait(): void {
    this.autoStartWaiting = false
    if (this.autoStartTimer) clearTimeout(this.autoStartTimer)
    this.autoStartTimer = null
  }

  /**
   * One look for the devices the failed start at app start named. Still missing: look again later.
   * All there: start, once; a failure then is not a missing device, so it is reported and the wait ends.
   */
  private async startWhenDevicesAppear(): Promise<void> {
    const m = this.manager.status()
    // started by hand meanwhile, or the engine itself is not up: nothing left to wait for
    if (m.running || m.phase !== 'ready') {
      this.autoStartWaiting = false
      return
    }
    // refresh: the engine only sees devices that existed when it last looked
    const devices = await this.manager.devicesList(true)
    if (!this.autoStartWaiting) return // Stop or a shutdown came while the engine answered
    const { input_name, output_name } = this.store.get().settings
    const missing: string[] = []
    if (input_name !== null && !devices.inputs.includes(input_name)) missing.push(input_name)
    if (output_name !== null && !devices.outputs.includes(output_name)) missing.push(output_name)
    if (missing.length > 0) {
      if (!this.autoStartWaitLogged) {
        this.autoStartWaitLogged = true
        this.deps.log(`mic: not plugged in yet: ${missing.join('; ')}. Microphone processing starts when it is there.`)
      }
      this.scheduleAutoStartCheck()
      return
    }
    this.autoStartWaiting = false
    await this.start()
    this.deps.log('mic: the devices are there now; microphone processing started')
  }

  /**
   * The no-input check, fed with every meters update. A stream whose input has not changed for
   * noInputMs is restarted with a fresh device list. While it stays dead it is restarted again, at
   * growing gaps (NO_INPUT_RETRY_MS), until real sound comes through: a headset that
   * sends nothing right after a start often works when the stream is opened again later (the user's
   * own Stop/Start fixed it where the single early restart did not). A restart only happens while no
   * sound comes in, so it never cuts off speech.
   */
  private watchInput(m: MicMeters): void {
    const flatMs = this.deps.noInputMs ?? 10000
    if (flatMs <= 0) return
    if (!this.manager.status().running || this.noInputRestarting) {
      this.watching = false
      return
    }
    const now = (this.deps.now ?? Date.now)()
    if (!this.watching) {
      this.inputWatch.reset(now)
      this.watching = true
    }
    const r = this.inputWatch.feed(m.mic_db, now)
    if (r.live) {
      const wasDead = this.noInputAttempts > 0
      this.noInputSilent = false
      this.noInputAttempts = 0 // sound came through: a later silence starts the count again
      if (wasDead) {
        this.deps.log('mic: sound is coming from the microphone again')
        this.deps.inputTrouble?.(null) // micdoc
      }
      if (this.notice?.kind === 'stillSilent') {
        this.notice = null
        this.push()
      }
    }
    if (r.flat) this.noInputSilent = true
    if (!this.noInputSilent) return
    if (this.noInputAttempts > 0 && now < this.lastNoInputRestartAt + this.noInputGapMs()) return
    if (this.inputWatch.stillFor(now) < flatMs) return // only after a full window without any change: never while sound comes in
    const device = this.store.get().settings.input_name ?? '?'
    void this.restartForNoInput(device, flatMs, this.inputWatch.level, now)
  }

  private noInputGapMs(): number {
    return NO_INPUT_RETRY_MS[Math.min(this.noInputStep, NO_INPUT_RETRY_MS.length - 1)] ?? 300_000
  }

  /** Windows lost an audio device and may have re-created it: a silent microphone is tried again now, not at the end of a long gap. */
  audioDeviceRemoved(): void {
    this.noInputStep = 0
  }

  /** Stop, let the engine re-scan the devices (it cannot while a stream is open), start again. */
  private async restartForNoInput(device: string, flatMs: number, level: number | null, now: number): Promise<void> {
    this.noInputAttempts += 1
    const attempt = this.noInputAttempts
    this.noInputStep = attempt === 1 ? 0 : this.noInputStep + 1
    this.lastNoInputRestartAt = now
    const seconds = String(Math.round(flatMs / 1000))
    const next = String(Math.round(this.noInputGapMs() / 1000))
    if (attempt === 1) {
      this.deps.log(
        `mic: no sound from ${device} for ${seconds} s while running (input level stuck at ${String(level)} dB); ` +
          `restarting the microphone stream with a fresh device list (again in ${next} s while it stays silent)`
      )
      this.notice = { kind: 'restarted', text: t('mic.notice.noInputRestarted', { device, seconds }) }
    } else {
      // every attempt up to the 5th, then every 10th: a long silence must not push the rest out of the log
      if (attempt <= 5 || attempt % 10 === 0) {
        this.deps.log(`mic: still no sound from ${device} (input level stuck at ${String(level)} dB); restart ${String(attempt)}, again in ${next} s while it stays silent`)
      }
      this.notice = { kind: 'stillSilent', text: t('mic.notice.noInputStill', { device }) }
      // micdoc: the first restart did not bring sound back: look at the mic's Windows endpoint (once per silent stretch)
      if (attempt === 2 && device !== '?') this.deps.inputTrouble?.({ kind: 'silent', device, detail: `input level stuck at ${String(level)} dB after ${String(attempt - 1)} restart(s) of the stream` })
    }
    this.noInputRestarting = true
    this.watching = false
    this.push()
    const wasMonitoring = this.manager.status().monitoring
    try {
      await this.manager.stop()
      await this.manager.devicesList(true)
      await this.manager.start()
      if (wasMonitoring) await this.manager.monitor(true)
      if (attempt === 1) this.deps.log('mic: the microphone stream was restarted')
    } catch (e) {
      this.reportBackground('restart', e)
      // The device may still be on its way back: start once the engine lists it, as at app start.
      if (!this.manager.status().running) {
        this.autoStartWaiting = true
        this.scheduleAutoStartCheck()
      }
    } finally {
      this.noInputRestarting = false
    }
  }

  async shutdown(): Promise<string[]> {
    this.cancelAutoStartWait()
    this.store.flush()
    return this.manager.shutdown()
  }
}

function engineNotFoundMessage(loc: { tried: { path: string }[] }): string {
  return t('mic.error.engineNotFound', { paths: loc.tried.map((tried) => tried.path).join('; ') })
}

/** The keys of a settings object the engine accepts in "set" (names only when they are real strings). */
export function sendableSettings(s: MicSettings): MicSettingsPatch {
  const out: Record<string, unknown> = {}
  const rec = s as unknown as Record<string, unknown>
  for (const k of [...MIC_NUMERIC_KEYS, ...MIC_BOOL_KEYS]) out[k] = rec[k]
  for (const k of MIC_NAME_KEYS) if (typeof rec[k] === 'string' && rec[k] !== '') out[k] = rec[k]
  return out as MicSettingsPatch
}
