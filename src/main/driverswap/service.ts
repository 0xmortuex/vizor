/**
 * driverswap: compares the sound and network drivers with the ones seen at the last start, once per app start, and
 * keeps the changes in driver-swap.json for the Doctor and "What changed?". Shows no notification about a change.
 */
import type { DoctorCheck } from '../../shared/doctor'
import {
  afterDevicesRead,
  createDefaultDriverSwapFile,
  DRIVERSWAP_FILE,
  DRIVERSWAP_FILE_VERSION,
  driverSwapFileSchema,
  findSwaps,
  recentSwaps,
  swapNames,
  type DriverDevices,
  type DriverSwap,
  type DriverSwapFile,
  type InstalledUpdate
} from '../../shared/driverswap'
import { fmt, t } from '../i18n'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'

const DRIVERSWAP_SPEC: VersionedFileSpec<DriverSwapFile> = {
  label: DRIVERSWAP_FILE,
  version: DRIVERSWAP_FILE_VERSION,
  schema: driverSwapFileSchema,
  migrations: {},
  createDefault: createDefaultDriverSwapFile
}

export interface DriverSwapDeps {
  filePath: string
  now(): Date
  devices(): Promise<DriverDevices>
  /** Updates Windows Update installed at or after this time (UTC ISO). */
  updates(sinceIso: string): Promise<InstalledUpdate[]>
  report(message: string): void
}

export class DriverSwapService {
  private readonly store: VersionedStore<DriverSwapFile>

  constructor(private readonly d: DriverSwapDeps) {
    this.store = VersionedStore.open(d.filePath, DRIVERSWAP_SPEC)
  }

  private file(): DriverSwapFile {
    if (this.store.loadError) throw new Error(this.store.loadError)
    return this.store.get()
  }

  /** Newest first. Raises when driver-swap.json cannot be read. */
  changes(): DriverSwap[] {
    return this.file().changes
  }

  /** One read and compare. The new drivers and the change they make are saved in one write, so a crash before it loses nothing. */
  async check(): Promise<void> {
    const file = this.file()
    const at = this.d.now().toISOString() // before the read: an update that lands during it belongs to the next check
    const devices = await this.d.devices()
    let updates: InstalledUpdate[] = []
    if (file.readAt !== null && findSwaps(file.devices, devices).length > 0) {
      try {
        updates = await this.d.updates(file.readAt)
      } catch (err) {
        this.d.report(t('doctor.driverswap.err.log', { error: (err as Error).message }))
      }
    }
    this.store.update((f) => afterDevicesRead(f, devices, at, updates))
  }

  /** One row per change noticed in the last 14 days; none when nothing changed. */
  doctorChecks(): DoctorCheck[] {
    return recentSwaps(this.changes(), this.d.now()).map((s, i) => ({
      id: `driverswap-${i}`,
      group: s.kind === 'audio' ? 'audio' : 'system',
      title: t(`doctor.driverswap.title.${s.kind}`),
      status: 'pass',
      info: true,
      shown: true,
      detail: t(s.windowsUpdateAt ? 'doctor.driverswap.byUpdate' : 'doctor.driverswap.noticed', {
        ...swapNames(s),
        day: fmt().date(new Date(s.windowsUpdateAt ?? s.noticedAt), { day: 'numeric', month: 'short' })
      }),
      todo: null
    }))
  }
}
