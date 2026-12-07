/**
 * Graphics driver check (driver-check.json: own file, own version, atomic writes).
 *
 * - snapshot(): reads the adapters (kept for a minute) and, when the automatic check is due (an NVIDIA card
 *   and no lookup in the last 24 hours), runs the lookup first. AMD, Intel and other cards never cause one.
 * - check(): "Check now": reads the adapters again and looks up now.
 * - A failed lookup is stored as that card's result with the reason, so the page shows the reason and never
 *   "up to date"; it is also written to the app log.
 * - openDownloadPage(url): only a vendor page or the NVIDIA driver page from the last lookup; refused in safe mode.
 */
import {
  createDefaultDriverFile,
  driverFileSchema,
  DRIVER_FILE,
  DRIVER_FILE_VERSION,
  gpuStatus,
  isAllowedDownloadUrl,
  isCheckDue,
  nextCheckAt,
  nvidiaNames,
  nvidiaOsId,
  primaryIndex,
  type DriverFile,
  type DriverSnapshot,
  type DriverTrack
} from '../../shared/driver'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { Detection } from './detect'
import { lookupNvidia, type FetchText } from './nvidia'

export const DRIVER_SPEC: VersionedFileSpec<DriverFile> = {
  label: DRIVER_FILE,
  version: DRIVER_FILE_VERSION,
  schema: driverFileSchema,
  migrations: {},
  createDefault: createDefaultDriverFile
}

/** Adapters are read again after this long (or on "Check now"). */
export const DETECT_TTL_MS = 60_000

export interface DriverDeps {
  filePath: string
  detect: () => Promise<Detection>
  fetchText: FetchText
  /** os.release(), for NVIDIA's Windows 10 / 11 id. */
  osRelease: string
  now: () => Date
  /** Made-up adapters and answers (safe mode without VIZOR_DRIVER_LIVE=1). */
  fake: boolean
  /** Safe mode: never open anything. */
  safeMode: boolean
  openExternal: (url: string) => Promise<void>
  log: { info: (line: string) => void; error: (line: string) => void }
  /** The main-process text for "refused in safe mode". */
  safeRefusal: () => string
}

export class DriverService {
  private readonly store: VersionedStore<DriverFile>
  private detection: { at: number; value: Detection; error: null } | { at: number; value: null; error: string } | null = null
  private inflight: Promise<void> | null = null
  private detecting: Promise<void> | null = null

  constructor(private readonly d: DriverDeps) {
    this.store = VersionedStore.open(d.filePath, DRIVER_SPEC)
    if (this.store.loadError) d.log.error(`driver check: ${this.store.loadError}`)
  }

  private detect(force: boolean): Promise<void> {
    const now = this.d.now().getTime()
    if (this.detecting) return this.detecting
    if (!force && this.detection !== null && now - this.detection.at < DETECT_TTL_MS) return Promise.resolve()
    this.detecting = (async () => {
      try {
        const value = await this.d.detect()
        if (value.nvidiaSmi?.error) this.d.log.error(`driver check: nvidia-smi: ${value.nvidiaSmi.error}`)
        this.detection = { at: now, value, error: null }
      } catch (err) {
        // Shown on the page (detectError) and logged; the rest of the page still works.
        const msg = (err as Error).message
        this.d.log.error(`driver check: the graphics adapters could not be read: ${msg}`)
        this.detection = { at: now, value: null, error: msg }
      }
    })().finally(() => {
      this.detecting = null
    })
    return this.detecting
  }

  private lookup(): Promise<void> {
    if (this.inflight) return this.inflight
    this.inflight = (async () => {
      const names = nvidiaNames(this.detection?.value?.gpus ?? [])
      if (names.length === 0) return
      const results = await lookupNvidia(names, nvidiaOsId(this.d.osRelease), this.d.fetchText)
      for (const r of results) {
        if (r.ok) this.d.log.info(`driver check: ${r.gpuName}: newest Game Ready ${r.gameReady?.version ?? 'none'}, Studio ${r.studio?.version ?? 'none'}`)
        else this.d.log.error(`driver check: ${r.gpuName}: ${r.error.code}: ${r.error.detail}`)
      }
      const at = this.d.now().toISOString()
      this.store.update((f) => ({ ...f, lastCheck: { at, results } }))
    })().finally(() => {
      this.inflight = null
    })
    return this.inflight
  }

  /** The page's view; runs the automatic lookup first when it is due. */
  async snapshot(): Promise<DriverSnapshot> {
    await this.detect(false)
    const gpus = this.detection?.value?.gpus ?? []
    if (this.store.loadError === null && isCheckDue(this.store.get(), gpus, this.d.now())) await this.lookup()
    return this.view()
  }

  /** "Check now": read the adapters again and look up now. */
  async check(): Promise<DriverSnapshot> {
    if (this.store.loadError) throw new Error(`${this.store.loadError}. Use "Keep a copy and start fresh" first.`)
    await this.detect(true)
    await this.lookup()
    return this.view()
  }

  // nvprofile: begin
  /** The adapters' vendors (the same detection, kept for a minute; no lookup). Raises when they cannot be read. */
  async gpuVendors(): Promise<string[]> {
    await this.detect(false)
    if (this.detection?.error) throw new Error(this.detection.error)
    return (this.detection?.value?.gpus ?? []).map((g) => g.vendor)
  }
  // nvprofile: end

  setTrack(track: DriverTrack): DriverSnapshot {
    this.store.update((f) => ({ ...f, track }))
    return this.view()
  }

  resetBroken(): DriverSnapshot {
    const aside = this.store.resetBroken()
    this.d.log.info(`driver check: the unreadable file was moved to ${aside}`)
    return this.view()
  }

  async openDownloadPage(url: string): Promise<void> {
    if (this.d.safeMode) throw new Error(this.d.safeRefusal())
    if (!isAllowedDownloadUrl(url)) throw new Error(`Not a driver download page: ${url}`)
    await this.d.openExternal(url)
  }

  private view(): DriverSnapshot {
    const file = this.store.get()
    const gpus = this.detection?.value?.gpus ?? []
    const statuses = gpus.map((g) => gpuStatus(g, file))
    return {
      gpus,
      detectError: this.detection?.error ?? null,
      nvidiaSmi: this.detection?.value?.nvidiaSmi ?? null,
      statuses,
      primary: primaryIndex(statuses),
      track: file.track,
      lastCheckAt: file.lastCheck?.at ?? null,
      nextCheckAt: nextCheckAt(file, gpus),
      fake: this.d.fake,
      loadError: this.store.loadError
    }
  }
}
