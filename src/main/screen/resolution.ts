/**
 * The resolution list (from Vizor). A size is applied the way Vizor did it: the display's highest refresh rate at
 * that size, stretched to fill the screen when it is narrower than native, and saved in Windows' display settings so
 * it stays after Windows redraws the screen. A size Windows does not list is first added as an NVIDIA custom
 * resolution (the same as NVIDIA Control Panel > Custom resolution).
 *
 * All access to Windows goes through `ResolutionBackend`; tests and safe mode use the memory one.
 */
import {
  buildRows,
  defaultResolutions,
  MAX_RESOLUTIONS,
  maxHzAt,
  nativeSize,
  sameSize,
  SCREEN_FILE_VERSION,
  screenFileSchema,
  type ResolutionEntry,
  type ScreenFile,
  type ScreenMode,
  type ScreenState,
  type Size
} from '../../shared/screen'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export interface ResolutionBackend {
  /** Every mode the primary display offers. */
  modes(): ScreenMode[]
  current(): ScreenMode
  /** Switch the primary display and save it in Windows' display settings. Raises with a sentence on failure. */
  setResolution(size: Size, refreshHz: number, stretch: boolean): void
  /** An NVIDIA driver answers (custom resolutions can be added). */
  nvidiaAvailable(): boolean
  /** Add a custom resolution through NVAPI at this refresh rate. Raises with a sentence on failure. */
  addCustomResolution(size: Size, refreshHz: number): void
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
    return {
      current,
      native,
      rows: buildRows(this.list(native), modes, current, native),
      previous: this.store.get().previous,
      nvidia,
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

  /** Switch to this size. A size Windows does not list is added through NVIDIA first. */
  apply(size: Size): ScreenState {
    const before = this.d.backend.current()
    if (sameSize(before, size)) return this.state()
    let modes = this.d.backend.modes()
    const native = nativeSize(modes)
    if (maxHzAt(modes, size) === null) {
      if (!this.d.backend.nvidiaAvailable()) throw new Error(t('screen.res.notListedNoNvidia', { size: `${size.width} x ${size.height}` }))
      // Vizor adds a custom size at the native size's highest rate.
      const hz = (native && maxHzAt(modes, native)) ?? before.refreshHz
      this.d.backend.addCustomResolution(size, hz)
      this.d.log(`screen: added NVIDIA custom resolution ${size.width}x${size.height} @ ${hz} Hz`)
      modes = this.d.backend.modes()
    }
    const hz = maxHzAt(modes, size)
    if (hz === null) throw new Error(t('screen.res.stillMissing', { size: `${size.width} x ${size.height}` }))
    const stretch = native !== null && !sameSize(native, size)
    this.d.backend.setResolution(size, hz, stretch)
    this.d.log(`screen: resolution ${before.width}x${before.height} -> ${size.width}x${size.height} @ ${hz} Hz${stretch ? ' (stretched)' : ''}`)
    this.store.update((f) => ({ ...f, previous: { width: before.width, height: before.height } }))
    return this.state()
  }

  /** Back to the size before the last change (or to native when there is none). */
  goBack(): ScreenState {
    const prev = this.store.get().previous ?? nativeSize(this.d.backend.modes())
    if (!prev) throw new Error(t('screen.res.noPrevious'))
    return this.apply(prev)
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

  constructor(public list: ScreenMode[] = [
    { width: 1920, height: 1080, refreshHz: 60 },
    { width: 1920, height: 1080, refreshHz: 144 },
    { width: 1680, height: 1050, refreshHz: 60 },
    { width: 1440, height: 1080, refreshHz: 60 },
    { width: 1440, height: 1080, refreshHz: 144 },
    { width: 1280, height: 720, refreshHz: 60 }
  ]) {}

  modes(): ScreenMode[] {
    return this.list.map((m) => ({ ...m }))
  }

  current(): ScreenMode {
    return { ...this.mode }
  }

  setResolution(size: Size, refreshHz: number, stretch: boolean): void {
    if (this.failSet) throw this.failSet
    this.calls.push(`set ${size.width}x${size.height}@${refreshHz}${stretch ? ' stretch' : ''}`)
    this.mode = { ...size, refreshHz }
  }

  nvidiaAvailable(): boolean {
    return this.nvidia
  }

  addCustomResolution(size: Size, refreshHz: number): void {
    this.calls.push(`custom ${size.width}x${size.height}@${refreshHz}`)
    this.list.push({ ...size, refreshHz })
  }
}
