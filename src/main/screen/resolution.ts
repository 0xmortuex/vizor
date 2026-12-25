/**
 * The resolution list (from Vizor). A size is applied the way Vizor did it: the display's highest refresh rate at
 * that size, stretched to fill the screen when it is narrower than native, and saved in Windows' display settings so
 * it stays after Windows redraws the screen. A size Windows does not list is first added as an NVIDIA custom
 * resolution (the same as NVIDIA Control Panel > Custom resolution).
 *
 * Putting a mode back (Go back, a game profile ending) is exact: the same size, refresh rate and stretch as before,
 * never "the highest rate". A game profile's changes do not touch the page's Go back target.
 *
 * All access to Windows goes through `ResolutionBackend`; tests and safe mode use the memory one.
 */
import {
  buildRows,
  defaultResolutions,
  ratesAt,
  MAX_RESOLUTIONS,
  maxHzAt,
  nativeSize,
  sameSize,
  SCREEN_FILE_VERSION,
  screenFileSchema,
  type CustomResolutionProblem,
  type CustomTiming,
  type ExactMode,
  type ResolutionEntry,
  type ScreenFile,
  type ScreenMode,
  type ScreenState,
  type Size
} from '../../shared/screen'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'
import { NvCustomError } from './nv-error'

export interface ResolutionBackend {
  /** Every mode the primary display offers. */
  modes(): ScreenMode[]
  current(): ScreenMode
  /** Whether the current mode stretches the picture to fill the screen; null when Windows does not say. */
  currentStretch(): boolean | null
  /** Switch the primary display and save it in Windows' display settings. Raises with a sentence on failure. */
  setResolution(size: Size, refreshHz: number, stretch: boolean): void
  /** An NVIDIA driver answers (custom resolutions can be added). */
  nvidiaAvailable(): boolean
  /**
   * Add a custom resolution through NVAPI at this refresh rate, its timing worked out the `timing` way (`native` is
   * the display's native size, used by `cvtRb`). Raises an NvCustomError on failure.
   */
  addCustomResolution(size: Size, refreshHz: number, timing: CustomTiming, native: Size): void
  /** Only work out (NVAPI GetTiming, changes nothing) the timing `addCustomResolution` would use, in words. Raises an NvCustomError. */
  computeTiming(size: Size, refreshHz: number, timing: CustomTiming, native: Size): string
}

/** A custom resolution NVIDIA refused, with what the page needs to offer the user a choice. */
export class CustomResolutionFailed extends Error {
  constructor(readonly problem: CustomResolutionProblem) {
    super(problem.message)
    this.name = 'CustomResolutionFailed'
  }
}

/** Options of `apply`. `remember: false` (game profiles) leaves the page's Go back target alone. */
export interface ApplyOptions {
  remember?: boolean
}

export const SCREEN_SPEC: VersionedFileSpec<ScreenFile> = {
  label: 'screen.json',
  version: SCREEN_FILE_VERSION,
  schema: screenFileSchema,
  migrations: {},
  createDefault: () => ({ version: SCREEN_FILE_VERSION, resolutions: null, previous: null })
}

/** NVIDIA custom resolutions need a width that is a multiple of 8 (Vizor rounds the same way). */
export const roundWidth = (w: number): number => Math.round(w / 8) * 8

export interface ResolutionDeps {
  filePath: string
  safeMode: boolean
  backend: ResolutionBackend
  log: (line: string) => void
}

export class ResolutionService {
  private readonly store: VersionedStore<ScreenFile>
  /** The last custom resolution refused from the Screen page (kept in memory only). */
  private customProblem: CustomResolutionProblem | null = null

  constructor(private readonly d: ResolutionDeps) {
    this.store = VersionedStore.open(d.filePath, SCREEN_SPEC)
  }

  private read(): { modes: ScreenMode[]; current: ScreenMode | null; problem: string | null } {
    try {
      return { modes: this.d.backend.modes(), current: this.d.backend.current(), problem: null }
    } catch (err) {
      return { modes: [], current: null, problem: t('screen.res.unreadable', { error: (err as Error).message }) }
    }
  }

  private list(native: Size | null): ResolutionEntry[] {
    const saved = this.store.get().resolutions
    if (saved) return saved
    return native ? defaultResolutions(native) : []
  }

  state(): ScreenState {
    const { modes, current, problem } = this.read()
    const native = nativeSize(modes)
    let nvidia = false
    try {
      nvidia = this.d.backend.nvidiaAvailable()
    } catch (err) {
      this.d.log(`screen: NVIDIA check failed: ${(err as Error).message}`)
    }
    const rows = buildRows(this.list(native), modes, current, native)
    // Before additions were recorded: a size added by hand because Windows did not list it, and listed now.
    const earlier = nvidia ? rows.filter((r) => r.custom) : []
    const added = [...(this.store.get().nvidiaAdded ?? []), ...earlier]
    return {
      current,
      native,
      rows,
      previous: this.store.get().previous,
      customProblem: this.customProblem,
      nvidia,
      nvidiaAdded: added.filter((s, i) => maxHzAt(modes, s) !== null && added.findIndex((o) => sameSize(o, s)) === i).map((s) => ({ width: s.width, height: s.height })),
      problem: problem ?? this.store.loadError,
      safeMode: this.d.safeMode
    }
  }

  private writeList(change: (list: ResolutionEntry[]) => ResolutionEntry[]): void {
    const native = nativeSize(this.d.backend.modes())
    this.store.update((f) => ({ ...f, resolutions: change(this.list(native)) }))
  }

  /** Add a size to the list (width rounded to a multiple of 8). Nothing on the display changes yet. */
  add(size: Size): ScreenState {
    const s = { width: roundWidth(size.width), height: size.height }
    if (s.width < 640 || s.width > 7680 || s.height < 480 || s.height > 4320) throw new Error(t('screen.res.outOfRange'))
    const native = nativeSize(this.d.backend.modes())
    const list = this.list(native)
    if (list.some((e) => sameSize(e, s))) throw new Error(t('screen.res.already', { size: `${s.width} x ${s.height}` }))
    if (list.length >= MAX_RESOLUTIONS) throw new Error(t('screen.res.full', { max: MAX_RESOLUTIONS }))
    this.writeList((l) => [...l, { ...s, favourite: false, custom: maxHzAt(this.d.backend.modes(), s) === null }])
    return this.state()
  }

  remove(size: Size): ScreenState {
    this.writeList((l) => l.filter((e) => !sameSize(e, size)))
    return this.state()
  }

  setFavourite(size: Size, favourite: boolean): ScreenState {
    this.writeList((l) => l.map((e) => (sameSize(e, size) ? { ...e, favourite } : e)))
    return this.state()
  }

  /** The mode in use now, exactly (size, rate, stretch). */
  exactNow(): ExactMode {
    const now = this.d.backend.current()
    const stretch = this.d.backend.currentStretch()
    // Windows did not say whether it stretches: the same rule `apply` uses (narrower than native = stretched).
    const native = stretch === null ? nativeSize(this.d.backend.modes()) : null
    return { ...now, stretch: stretch ?? (native !== null && !sameSize(native, now)) }
  }

  private remember(before: ExactMode): void {
    this.store.update((f) => ({ ...f, previous: { width: before.width, height: before.height, refreshHz: before.refreshHz, stretch: before.stretch } }))
  }

  /** Add `size` through NVIDIA at `hz`; a refusal becomes a CustomResolutionFailed with the choices for the page. */
  private addCustom(size: Size, hz: number, timing: CustomTiming, modes: ScreenMode[], native: Size): void {
    try {
      this.d.backend.addCustomResolution(size, hz, timing, native)
    } catch (err) {
      const e = err as Error
      const nv = err instanceof NvCustomError ? err : null
      this.d.log(`screen: NVIDIA custom resolution ${size.width}x${size.height} @ ${hz} Hz (${timing}) failed: ${e.message}${nv?.detail ? ` [${nv.detail}]` : ''}`)
      let cvtRb: CustomResolutionProblem['cvtRb'] = null
      if (timing !== 'cvtRb') {
        try {
          cvtRb = { ok: true, detail: this.d.backend.computeTiming(size, hz, 'cvtRb', native) }
        } catch (err2) {
          cvtRb = { ok: false, error: (err2 as Error).message }
        }
      }
      throw new CustomResolutionFailed({
        size: { width: size.width, height: size.height },
        refreshHz: hz,
        timing,
        message: t('screen.res.customRefused', { size: `${size.width} x ${size.height}`, hz, error: e.message }),
        stage: nv?.stage ?? null,
        code: nv?.code ?? null,
        detail: nv?.detail ?? null,
        nativeRates: ratesAt(modes, native),
        cvtRb
      })
    }
    // A broken screen.json must not fail a resolution that did change.
    if (this.store.loadError === null) this.store.update((f) => ({ ...f, nvidiaAdded: [...(f.nvidiaAdded ?? []).filter((s) => !sameSize(s, size)), { width: size.width, height: size.height }] }))
    this.d.log(`screen: added NVIDIA custom resolution ${size.width}x${size.height} @ ${hz} Hz (${timing})`)
  }

  /** Set `size` at `hz` (null = its highest rate), stretched when narrower than native. */
  private switchTo(before: ScreenMode, size: Size, hz: number | null, native: Size | null): void {
    const modes = this.d.backend.modes()
    const rate = hz ?? maxHzAt(modes, size)
    if (rate === null || !ratesAt(modes, size).includes(rate)) throw new Error(t('screen.res.stillMissing', { size: `${size.width} x ${size.height}` }))
    const stretch = native !== null && !sameSize(native, size)
    this.d.backend.setResolution(size, rate, stretch)
    this.d.log(`screen: resolution ${before.width}x${before.height} -> ${size.width}x${size.height} @ ${rate} Hz${stretch ? ' (stretched)' : ''}`)
  }

  /**
   * Switch to this size at its highest rate. A size Windows does not list is added through NVIDIA first, at the
   * native size's highest rate (Vizor's way); a refusal raises CustomResolutionFailed. `remember` (default true)
   * makes the mode before it the page's Go back target.
   */
  apply(size: Size, opts: ApplyOptions = {}): ScreenState {
    const before = this.exactNow()
    if (sameSize(before, size)) return this.state()
    const modes = this.d.backend.modes()
    const native = nativeSize(modes)
    if (maxHzAt(modes, size) === null) {
      if (!native) throw new Error(t('screen.res.unreadable', { error: 'Windows listed no display modes' }))
      if (!this.d.backend.nvidiaAvailable()) throw new Error(t('screen.res.notListedNoNvidia', { size: `${size.width} x ${size.height}` }))
      this.addCustom(size, maxHzAt(modes, native) ?? before.refreshHz, 'auto', modes, native)
    }
    this.switchTo(before, size, null, native)
    if (opts.remember !== false) this.remember(before)
    return this.state()
  }

  /** The Screen page's Apply: an NVIDIA refusal is kept for the page to show with its choices, not raised. */
  applyFromPage(size: Size): ScreenState {
    try {
      const s = this.apply(size)
      this.customProblem = null
      return { ...s, customProblem: null }
    } catch (err) {
      if (!(err instanceof CustomResolutionFailed)) throw err
      this.customProblem = err.problem
      return this.state()
    }
  }

  /**
   * The user's choice after a refusal: add `size` at `hz` with this timing, then switch to it at that rate. Another
   * refusal is kept for the page like the first one.
   */
  applyCustom(size: Size, hz: number, timing: CustomTiming): ScreenState {
    const before = this.exactNow()
    const modes = this.d.backend.modes()
    const native = nativeSize(modes)
    if (!native) throw new Error(t('screen.res.unreadable', { error: 'Windows listed no display modes' }))
    if (!this.d.backend.nvidiaAvailable()) throw new Error(t('screen.res.notListedNoNvidia', { size: `${size.width} x ${size.height}` }))
    try {
      if (!ratesAt(modes, size).includes(hz)) this.addCustom(size, hz, timing, modes, native)
    } catch (err) {
      if (!(err instanceof CustomResolutionFailed)) throw err
      this.customProblem = err.problem
      return this.state()
    }
    this.customProblem = null
    this.switchTo(before, size, hz, native)
    this.remember(before)
    return this.state()
  }

  dismissCustomProblem(): ScreenState {
    this.customProblem = null
    return this.state()
  }

  /**
   * Put back exactly this mode (size, rate, stretch). A mode Windows no longer lists is refused with the reason;
   * the Go back target is not changed.
   */
  restore(mode: ExactMode): ScreenState {
    const now = this.exactNow()
    if (sameSize(now, mode) && now.refreshHz === mode.refreshHz && now.stretch === mode.stretch) return this.state()
    const modes = this.d.backend.modes()
    if (!ratesAt(modes, mode).includes(mode.refreshHz)) throw new Error(t('screen.res.exactGone', { size: `${mode.width} x ${mode.height}`, hz: mode.refreshHz }))
    this.d.backend.setResolution({ width: mode.width, height: mode.height }, mode.refreshHz, mode.stretch)
    this.d.log(`screen: resolution put back ${now.width}x${now.height} @ ${now.refreshHz} Hz -> ${mode.width}x${mode.height} @ ${mode.refreshHz} Hz${mode.stretch ? ' (stretched)' : ''}`)
    return this.state()
  }

  /** Back to the mode before the last change (exactly), or to native at its highest rate when there is none. */
  goBack(): ScreenState {
    const prev = this.store.get().previous
    if (prev && prev.refreshHz !== undefined) {
      const before = this.exactNow()
      const mode: ExactMode = { width: prev.width, height: prev.height, refreshHz: prev.refreshHz, stretch: prev.stretch ?? false }
      const s = this.restore(mode)
      this.remember(before)
      return { ...s, previous: this.store.get().previous }
    }
    // An older screen.json holds only the size: it goes back the way it did before (highest rate).
    const size = prev ?? nativeSize(this.d.backend.modes())
    if (!size) throw new Error(t('screen.res.noPrevious'))
    return this.apply(size)
  }

  resetBroken(): ScreenState {
    this.store.resetBroken()
    return this.state()
  }
}

/** Safe mode and tests: a display that lives in memory. */
export class MemoryResolutionBackend implements ResolutionBackend {
  mode: ScreenMode = { width: 1920, height: 1080, refreshHz: 144 }
  readonly calls: string[] = []
  nvidia = true
  failSet: Error | null = null
  stretch: boolean | null = false
  /** Custom resolutions NVIDIA refuses: `${timing}@${hz}` keys, e.g. 'auto@144'. */
  readonly refuseCustom = new Set<string>()

  constructor(public list: ScreenMode[] = [
    { width: 1920, height: 1080, refreshHz: 60 },
    { width: 1920, height: 1080, refreshHz: 144 },
    { width: 1680, height: 1050, refreshHz: 60 },
    { width: 1440, height: 1080, refreshHz: 60 },
    { width: 1440, height: 1080, refreshHz: 144 },
    { width: 1280, height: 720, refreshHz: 60 }
  ]) {}

  /**
   * Safe mode's display. VIZOR_SAFE_NV_REFUSE="auto@144,..." makes the made-up NVIDIA driver refuse those custom
   * resolutions, to show the page's choices (screenshots); nothing real is involved either way.
   */
  static forSafeMode(refuse: string | undefined): MemoryResolutionBackend {
    const b = new MemoryResolutionBackend()
    for (const key of (refuse ?? '').split(',')) if (key.trim() !== '') b.refuseCustom.add(key.trim())
    return b
  }

  modes(): ScreenMode[] {
    return this.list.map((m) => ({ ...m }))
  }

  current(): ScreenMode {
    return { ...this.mode }
  }

  currentStretch(): boolean | null {
    return this.stretch
  }

  setResolution(size: Size, refreshHz: number, stretch: boolean): void {
    if (this.failSet) throw this.failSet
    this.calls.push(`set ${size.width}x${size.height}@${refreshHz}${stretch ? ' stretch' : ''}`)
    this.mode = { width: size.width, height: size.height, refreshHz }
    if (this.stretch !== null) this.stretch = stretch
  }

  nvidiaAvailable(): boolean {
    return this.nvidia
  }

  addCustomResolution(size: Size, refreshHz: number, timing: CustomTiming): void {
    if (this.refuseCustom.has(`${timing}@${refreshHz}`)) throw new NvCustomError(t('screen.nv.timing', { code: -1 }), 'timing', -1, null)
    this.calls.push(`custom ${size.width}x${size.height}@${refreshHz}${timing === 'auto' ? '' : ` ${timing}`}`)
    this.list.push({ width: size.width, height: size.height, refreshHz })
  }

  computeTiming(size: Size, refreshHz: number, timing: CustomTiming): string {
    if (this.refuseCustom.has(`${timing}@${refreshHz}`)) throw new NvCustomError(t('screen.nv.timing', { code: -1 }), 'timing', -1, null)
    return `${timing} ${size.width}x${size.height} @ ${refreshHz} Hz (made up)`
  }
}
