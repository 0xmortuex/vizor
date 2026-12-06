/**
 * Eye protection and the picture filter (from Vizor), as Vizor's apply_all and route_eye do it:
 *
 * - Off: the overlay is stopped and the colour matrix carries no filter.
 * - Performance mode: the engine fits a 4x3 matrix (a fast low-res fit at once, the full one in the background,
 *   both cached by the rounded settings) and the colour-matrix owner applies it. Sharpen and clarity cannot be done
 *   with a matrix.
 * - Full mode: the engine runs the overlay (screen capture -> GPU shader -> composition) with the eye multipliers in
 *   its shader, so the colour-matrix owner drops its eye part while the overlay runs.
 *
 * Every change runs through one queue, so two quick changes never cross. Safe mode uses a memory matrix and never
 * starts the overlay.
 */
import {
  affineKey,
  createDefaultScreenColorFile,
  eyeRgb,
  filterParamsPatchSchema,
  filterParamsSchema,
  isNeutral,
  LOOKS,
  lookValues,
  MAX_FILTER_PROFILES,
  NO_TINT,
  SCREEN_COLOR_FILE_VERSION,
  screenColorFileSchema,
  type Affine,
  type FilterMode,
  type FilterParams,
  type FilterPreview,
  type LookKey,
  type ScreenColorFile,
  type ScreenColorState
} from '../../shared/screen-color'
import { visionMatrix, type VisionPreset } from '../../shared/screen-vision' // cbfilter
import { normalizeAccelerator, prettyAccelerator, reservedReason, type AppHotkey } from '../../shared/sound-hotkeys'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { ColorMatrixOwner } from './color-matrix'
import type { FilterEngineApi, OverlayInfo } from './filter-engine'
import { t } from '../i18n'

export const SCREEN_COLOR_SPEC: VersionedFileSpec<ScreenColorFile> = {
  label: 'screen-color.json',
  version: SCREEN_COLOR_FILE_VERSION,
  schema: screenColorFileSchema,
  migrations: {},
  createDefault: createDefaultScreenColorFile
}

const CACHE_MAX = 400

export interface HotkeyRegistrar {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export interface ScreenColorDeps {
  filePath: string
  safeMode: boolean
  matrix: ColorMatrixOwner
  /** Built with the service's own overlay callback (see `onOverlay`). */
  engine: (onOverlay: (info: OverlayInfo) => void) => FilterEngineApi
  /** A reason no hotkey is registered (safe mode), or null. */
  hotkeysOff: string | null
  registrar: HotkeyRegistrar
  /** Keys the rest of the app owns, named for a sentence. */
  others: () => AppHotkey[]
  changed: (state: ScreenColorState) => void
  /** A failure nobody is waiting for (the hotkey, a background fit). */
  report: (message: string) => void
  log: (line: string) => void
}

export class ScreenColorService {
  private readonly store: VersionedStore<ScreenColorFile>
  private readonly engine: FilterEngineApi
  private filterOn = false
  private overlayRunning = false
  private overlayError: string | null = null
  private backgroundError: string | null = null
  private readonly fullFits = new Map<string, Affine>()
  private readonly fastFits = new Map<string, Affine>()
  private readonly fitsRunning = new Set<string>()
  private fitGeneration = 0
  private chain: Promise<void> = Promise.resolve()
  private registeredKey: string | null = null
  private keyProblem: string | null = null
  private registeredVisionKey: string | null = null // cbfilter
  private visionKeyProblem: string | null = null // cbfilter

  constructor(private readonly d: ScreenColorDeps) {
    this.store = VersionedStore.open(d.filePath, SCREEN_COLOR_SPEC)
    this.engine = d.engine((info) => this.onOverlay(info))
  }

  // ---- state --------------------------------------------------------------------------------------------------

  state(): ScreenColorState {
    const file = this.store.get()
    const loc = this.engine.location()
    return {
      file,
      filterOn: this.filterOn,
      eyeRgb: eyeRgb(file.eye.level),
      overlayRunning: this.overlayRunning,
      overlayError: this.overlayError,
      notes: this.notes(file),
      fitting: this.fitsRunning.size > 0,
      fitGeneration: this.fitGeneration,
      engine: { ...loc, version: this.engine.version, error: this.engine.error, running: this.engine.running },
      hotkeyProblem: this.keyProblem,
      matrixProblem: this.d.matrix.unavailable,
      visionHotkeyProblem: this.visionKeyProblem, // cbfilter
      safeMode: this.d.safeMode,
      loadError: this.store.loadError
    }
  }

  private notes(f: ScreenColorFile): string[] {
    const out: string[] = []
    const p = f.filter.params
    if (this.filterOn && f.filter.mode === 'performance' && (p.sharpen !== 0 || p.clarity !== 0)) out.push(t('screen.filter.note.perfDetails'))
    if (this.filterOn && f.filter.mode === 'full' && this.d.safeMode) out.push(t('screen.filter.note.safeModeFull'))
    if (this.overlayError) out.push(t('screen.filter.note.fullFailed', { error: this.overlayError }))
    if (this.backgroundError) out.push(this.backgroundError)
    return out
  }

  private emit(): ScreenColorState {
    const s = this.state()
    this.d.changed(s)
    return s
  }

  /** The keys this feature holds, for the other pages' conflict checks. */
  ownHotkeysNamed(): AppHotkey[] {
    const f = this.store.get()
    const out: AppHotkey[] = f.hotkey === null ? [] : [{ name: t('screen.filter.hotkeyName'), accelerator: f.hotkey }]
    if (f.vision.hotkey !== null) out.push({ name: t('screen.vision.hotkeyName'), accelerator: f.vision.hotkey }) // cbfilter
    return out
  }

  // ---- start / stop -------------------------------------------------------------------------------------------

  /** At app start: eye protection (and the colour-vision preset, cbfilter) left on is switched on again (as Vizor does). */
  async start(): Promise<void> {
    this.applyKey()
    const f = this.store.get()
    if (!f.eye.on && !f.vision.on) return // cbfilter: or the colour-vision preset
    try {
      await this.queueApply()
    } catch (err) {
      if (f.eye.on) this.d.report(t('screen.eye.startFailed', { error: (err as Error).message }))
      if (f.vision.on) this.d.report(t('screen.vision.startFailed', { error: (err as Error).message })) // cbfilter
    }
    this.emit()
  }

  /** On quit: the screen colour back to normal, the overlay stopped, the engine ended. Returns problems. */
  async shutdown(): Promise<string[]> {
    const problems: string[] = []
    this.unregisterKey()
    try {
      this.d.matrix.close()
    } catch (err) {
      problems.push(t('screen.color.resetFailed', { error: (err as Error).message }))
    }
    try {
      problems.push(...(await this.engine.shutdown()))
    } catch (err) {
      problems.push(t('screen.engine.shutdownFailed', { error: (err as Error).message }))
    }
    return problems
  }

  /** Crash handler: put the screen colour back now (synchronous). */
  crashReset(): void {
    this.d.matrix.close()
  }

  // ---- applying -----------------------------------------------------------------------------------------------

  private queueApply(): Promise<void> {
    const run = this.chain.then(() => this.applyNow())
    // The next change waits for this one, whatever its outcome; the caller still gets this one's error.
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private async applyNow(): Promise<void> {
    const f = this.store.get()
    const p = f.filter.params
    const perf = f.filter.mode === 'performance'
    if (!this.filterOn) {
      await this.stopOverlay()
      this.d.matrix.setFilter(null)
    } else if (perf) {
      await this.stopOverlay()
      if (isNeutral(p, true)) this.d.matrix.setFilter(null)
      else this.d.matrix.setFilter(await this.affineNow(p))
    } else {
      this.d.matrix.setFilter(null)
      if (this.d.safeMode) {
        // Safe mode never captures or draws over the screen; the page says so.
      } else if (isNeutral(p, false)) {
        await this.stopOverlay()
      } else {
        const eye = f.eye.on ? eyeRgb(f.eye.level) : NO_TINT
        const params = { ...p, eye_r: eye[0], eye_g: eye[1], eye_b: eye[2] }
        const info = this.overlayRunning ? await this.engine.overlayParams(params) : await this.engine.overlayStart(params)
        this.overlayRunning = info.running
        this.overlayError = info.error
      }
    }
    this.d.matrix.setVision(f.vision.on ? visionMatrix(f.vision.preset) : null) // cbfilter: stays in the matrix in every mode
    this.routeEye()
  }

  /** Eye protection is in the overlay's shader while it runs, otherwise in the Windows colour matrix. */
  private routeEye(): void {
    const f = this.store.get()
    this.d.matrix.setOverlayMode(this.overlayRunning)
    this.d.matrix.setEye(f.eye.on ? eyeRgb(f.eye.level) : NO_TINT)
  }

  /** Stop the overlay (when it runs) and forget an old overlay error: it is not in use any more. */
  private async stopOverlay(): Promise<void> {
    this.overlayError = null
    if (!this.overlayRunning) return
    const info = await this.engine.overlayStop()
    this.overlayRunning = info.running
  }

  /** The overlay stopped on its own: eye protection goes back to the colour matrix. It is not restarted by itself. */
  private onOverlay(info: OverlayInfo): void {
    this.overlayRunning = info.running
    if (info.error) this.overlayError = info.error
    if (!info.running) {
      try {
        this.routeEye()
      } catch (err) {
        this.d.report((err as Error).message)
      }
    }
    this.d.log(`screen filter: overlay ${info.running ? 'running' : 'stopped'}${info.error ? ` (${info.error})` : ''}`)
    this.emit()
  }

  /** The full fit when it is cached; otherwise the fast one now, and the full one is worked out in the background. */
  private async affineNow(p: FilterParams): Promise<Affine> {
    const key = affineKey(p)
    const full = this.fullFits.get(key)
    if (full) return full
    let fast = this.fastFits.get(key)
    if (!fast) {
      fast = await this.engine.fitFast(p)
      if (this.fastFits.size > CACHE_MAX) this.fastFits.clear()
      this.fastFits.set(key, fast)
    }
    this.requestFull(p)
    return fast
  }

  private requestFull(p: FilterParams): void {
    const key = affineKey(p)
    if (this.fullFits.has(key) || this.fitsRunning.has(key)) return
    this.fitsRunning.add(key)
    this.engine.fit(p).then(
      (coef) => {
        this.fitsRunning.delete(key)
        if (this.fullFits.size > CACHE_MAX) this.fullFits.clear()
        this.fullFits.set(key, coef)
        this.fitGeneration += 1
        this.backgroundError = null
        const f = this.store.get()
        if (this.filterOn && f.filter.mode === 'performance' && affineKey(f.filter.params) === key) {
          this.queueApply().then(
            () => this.emit(),
            (err: unknown) => {
              this.d.report(t('screen.filter.applyFailed', { error: (err as Error).message }))
              this.emit()
            }
          )
        } else {
          this.emit()
        }
      },
      (err: unknown) => {
        this.fitsRunning.delete(key)
        this.backgroundError = t('screen.filter.fitFailed', { error: (err as Error).message })
        this.d.log(`screen filter: full fit failed: ${(err as Error).message}`)
        this.emit()
      }
    )
  }

  // ---- eye protection -----------------------------------------------------------------------------------------

  async setEye(patch: { on?: boolean; level?: number }): Promise<ScreenColorState> {
    const before = this.store.get().eye
    this.store.update((f) => ({ ...f, eye: { ...f.eye, ...patch } }))
    try {
      await this.queueApply()
    } catch (err) {
      if (patch.on === true && !before.on) {
        // Could not be switched on: it is saved as off again.
        this.store.update((f) => ({ ...f, eye: { ...f.eye, on: false } }))
        this.emit()
        throw new Error(t('screen.eye.couldNotStart', { error: (err as Error).message }), { cause: err })
      }
      this.emit()
      throw err
    }
    return this.emit()
  }

  // ---- the colour-vision preset (cbfilter) ----------------------------------------------------------------------
  // cbfilter: begin

  /** Choose a preset and/or switch it on or off. A preset that could not be switched on is saved as off again. */
  async setVision(patch: { on?: boolean; preset?: VisionPreset }): Promise<ScreenColorState> {
    const before = this.store.get().vision
    this.store.update((f) => ({ ...f, vision: { ...f.vision, ...patch } }))
    try {
      await this.queueApply()
    } catch (err) {
      if (!before.on && this.store.get().vision.on) {
        this.store.update((f) => ({ ...f, vision: { ...f.vision, on: false } }))
        await this.queueApply().catch((e: unknown) => this.d.log(`screen vision: switching off after a failed start failed: ${(e as Error).message}`))
        this.emit()
        throw new Error(t('screen.vision.couldNotStart', { error: (err as Error).message }), { cause: err })
      }
      this.emit()
      throw err
    }
    return this.emit()
  }

  /** The colour-vision hotkey: the last chosen preset on or off. A failure is reported (nobody is waiting). */
  toggleVision(): void {
    this.setVision({ on: !this.store.get().vision.on }).catch((err: unknown) => this.d.report(t('screen.vision.toggleFailed', { error: (err as Error).message })))
  }

  setVisionHotkey(accelerator: string | null): ScreenColorState {
    if (accelerator !== null) {
      const reason = this.checkKey(accelerator, 'vision')
      if (reason) throw new Error(reason)
    }
    this.store.update((f) => ({ ...f, vision: { ...f.vision, hotkey: accelerator } }))
    this.applyKey()
    return this.emit()
  }
  // cbfilter: end

  // ---- the filter ---------------------------------------------------------------------------------------------

  async setFilterOn(on: boolean): Promise<ScreenColorState> {
    const before = this.filterOn
    this.filterOn = on
    try {
      await this.queueApply()
    } catch (err) {
      if (on && !before) {
        this.filterOn = false
        await this.queueApply().catch((e: unknown) => this.d.log(`screen filter: switching off after a failed start failed: ${(e as Error).message}`))
      }
      this.emit()
      throw err
    }
    return this.emit()
  }

  /** The hotkey. A failure is reported (nobody is waiting for an answer). */
  toggle(): void {
    this.setFilterOn(!this.filterOn).catch((err: unknown) => this.d.report(t('screen.filter.toggleFailed', { error: (err as Error).message })))
  }

  private async change(update: (f: ScreenColorFile) => ScreenColorFile): Promise<ScreenColorState> {
    this.store.update(update)
    try {
      await this.queueApply()
    } catch (err) {
      this.emit()
      throw err
    }
    return this.emit()
  }

  setMode(mode: FilterMode): Promise<ScreenColorState> {
    return this.change((f) => ({ ...f, filter: { ...f.filter, mode } }))
  }

  async setParams(patch: Partial<FilterParams>): Promise<ScreenColorState> {
    const checked = filterParamsPatchSchema.parse(patch)
    return this.change((f) => ({ ...f, filter: { ...f.filter, params: filterParamsSchema.parse({ ...f.filter.params, ...checked }) } }))
  }

  /** Every slider back to Vizor's defaults. */
  reset(): Promise<ScreenColorState> {
    return this.change((f) => ({ ...f, filter: { ...f.filter, params: createDefaultScreenColorFile().filter.params } }))
  }

  /** A ready-made look: Normal turns the filter off; the others turn it on with that look. */
  async applyLook(key: LookKey): Promise<ScreenColorState> {
    const look = LOOKS.find((l) => l.key === key)
    if (!look) throw new Error(`unknown look ${key}`)
    this.store.update((f) => ({ ...f, filter: { ...f.filter, params: lookValues(look.over) } }))
    return this.setFilterOn(key !== 'normal')
  }

  // ---- profiles -----------------------------------------------------------------------------------------------

  saveProfile(rawName: string): ScreenColorState {
    const f = this.store.get()
    const name = rawName.trim() === '' ? t('screen.profiles.defaultName', { n: f.profiles.length + 1 }) : rawName.trim()
    const profile = { name, mode: f.filter.mode, params: { ...f.filter.params } }
    const exists = f.profiles.some((p) => p.name === name)
    if (!exists && f.profiles.length >= MAX_FILTER_PROFILES) throw new Error(t('screen.profiles.full', { max: MAX_FILTER_PROFILES }))
    this.store.update((x) => ({ ...x, profiles: exists ? x.profiles.map((p) => (p.name === name ? profile : p)) : [...x.profiles, profile] }))
    return this.emit()
  }

  async loadProfile(name: string): Promise<ScreenColorState> {
    const p = this.store.get().profiles.find((x) => x.name === name)
    if (!p) throw new Error(t('screen.profiles.missing', { name }))
    return this.change((f) => ({ ...f, filter: { mode: p.mode, params: { ...p.params } } }))
  }

  deleteProfile(name: string): ScreenColorState {
    if (!this.store.get().profiles.some((x) => x.name === name)) throw new Error(t('screen.profiles.missing', { name }))
    this.store.update((f) => ({ ...f, profiles: f.profiles.filter((p) => p.name !== name) }))
    return this.emit()
  }

  // ---- previews -----------------------------------------------------------------------------------------------

  /** The current settings on a neutral test scene, as they would reach the screen in the chosen mode. */
  async preview(scene: number, width: number, height: number): Promise<FilterPreview> {
    const f = this.store.get()
    const r = await this.engine.preview(f.filter.params, f.filter.mode, scene, width, height, true)
    if (!r.exact) this.requestFull(f.filter.params)
    this.emit()
    return r
  }

  /** The ready-made looks' thumbnails in the current mode. */
  async lookThumbs(width: number, height: number): Promise<{ key: LookKey; preview: FilterPreview }[]> {
    const mode = this.store.get().filter.mode
    const out: { key: LookKey; preview: FilterPreview }[] = []
    for (const l of LOOKS) {
      const v = lookValues(l.over)
      const preview = await this.engine.preview(v, mode, 0, width, height, false)
      if (!preview.exact) this.requestFull(v)
      out.push({ key: l.key, preview })
    }
    this.emit()
    return out
  }

  // ---- the hotkey and the engine path -------------------------------------------------------------------------

  private checkKey(accel: string, own: 'filter' | 'vision' = 'filter'): string | null {
    const reserved = reservedReason(accel, t)
    if (reserved) return reserved
    const n = normalizeAccelerator(accel)
    // cbfilter: the filter key and the colour-vision key must not be the same key either
    const f = this.store.get()
    const sibling = own === 'filter' ? (f.vision.hotkey === null ? [] : [{ name: t('screen.vision.hotkeyName'), accelerator: f.vision.hotkey }]) : f.hotkey === null ? [] : [{ name: t('screen.filter.hotkeyName'), accelerator: f.hotkey }]
    const hit = [...this.d.others(), ...sibling].find((o) => normalizeAccelerator(o.accelerator) === n)
    return hit ? t('screen.filter.hotkeyUsedBy', { key: prettyAccelerator(accel), name: hit.name }) : null
  }

  setHotkey(accelerator: string | null): ScreenColorState {
    if (accelerator !== null) {
      const reason = this.checkKey(accelerator)
      if (reason) throw new Error(reason)
    }
    this.store.update((f) => ({ ...f, hotkey: accelerator }))
    this.applyKey()
    return this.emit()
  }

  /** Re-register the key. Call after anything that clears every global shortcut. */
  applyKey(): void {
    this.unregisterKey()
    this.applyFilterKey()
    this.applyVisionKey() // cbfilter
  }

  private applyFilterKey(): void {
    this.keyProblem = null
    const key = this.store.get().hotkey
    if (key === null) return
    if (this.d.hotkeysOff !== null) {
      this.keyProblem = this.d.hotkeysOff
      return
    }
    const clash = this.checkKey(key)
    if (clash) {
      this.keyProblem = clash
      return
    }
    if (this.d.registrar.register(key, () => this.toggle())) this.registeredKey = key
    else this.keyProblem = t('screen.filter.hotkeyTaken', { key: prettyAccelerator(key) })
  }

  // cbfilter: begin (the colour-vision key, the same way as the filter key)
  private applyVisionKey(): void {
    this.visionKeyProblem = null
    const key = this.store.get().vision.hotkey
    if (key === null) return
    if (this.d.hotkeysOff !== null) {
      this.visionKeyProblem = this.d.hotkeysOff
      return
    }
    const clash = this.checkKey(key, 'vision')
    if (clash) {
      this.visionKeyProblem = clash
      return
    }
    if (this.d.registrar.register(key, () => this.toggleVision())) this.registeredVisionKey = key
    else this.visionKeyProblem = t('screen.filter.hotkeyTaken', { key: prettyAccelerator(key) })
  }
  // cbfilter: end

  private unregisterKey(): void {
    if (this.registeredKey !== null) this.d.registrar.unregister(this.registeredKey)
    this.registeredKey = null
    if (this.registeredVisionKey !== null) this.d.registrar.unregister(this.registeredVisionKey) // cbfilter
    this.registeredVisionKey = null // cbfilter
  }

  setEnginePath(p: string | null): ScreenColorState {
    if (p !== null && !/\.exe$/i.test(p.trim())) throw new Error(t('screen.engine.pathNotExe'))
    this.store.update((f) => ({ ...f, enginePath: p === null ? null : p.trim() }))
    return this.emit()
  }

  enginePathSetting(): string | null {
    return this.store.get().enginePath
  }

  async resetBroken(): Promise<ScreenColorState> {
    this.store.resetBroken()
    this.applyKey()
    await this.queueApply()
    return this.emit()
  }
}
