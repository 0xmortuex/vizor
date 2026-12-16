/**
 * pinghours: keeps ping by time of day (ping-hours.json). It owns no timer and no probe: like the ISP evidence
 * log it listens to the quality monitor's `update` event and, when a minute ends while a game is running, keeps
 * that minute's median ping to the first general target (not a game server, so the hours compare the same
 * thing whatever game was played). The rules are in src/shared/pinghours.ts.
 */
import type { NetqTargetData } from '../../shared/netq'
import {
  PINGHOURS_FILE,
  PINGHOURS_FILE_VERSION,
  PINGHOURS_MIGRATIONS,
  PINGHOURS_MIN_DAYS,
  addMinute,
  createDefaultPingHoursFile,
  minuteMedian,
  pingHoursFileSchema,
  pingHoursSummary,
  prunePingHours,
  type PingHoursFile,
  type PingHoursSnapshot
} from '../../shared/pinghours'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'

export const PINGHOURS_SPEC: VersionedFileSpec<PingHoursFile> = {
  label: PINGHOURS_FILE,
  version: PINGHOURS_FILE_VERSION,
  schema: pingHoursFileSchema,
  migrations: PINGHOURS_MIGRATIONS,
  createDefault: createDefaultPingHoursFile
}

export interface PingHoursDeps {
  filePath: string
  targets: () => readonly NetqTargetData[]
  gameRunning: () => boolean
  now?: () => number
  reportError: (message: string) => void
}

export class PingHoursService {
  private readonly store: VersionedStore<PingHoursFile>
  private openMinute: number | null = null
  private errorReported = false

  constructor(private readonly d: PingHoursDeps) {
    this.store = VersionedStore.open(d.filePath, PINGHOURS_SPEC)
  }

  private now(): number {
    return (this.d.now ?? Date.now)()
  }

  /** Called on every monitor update (about once a second). Works only when a new minute began. */
  observe(): void {
    const minute = Math.floor(this.now() / 60_000)
    const closing = this.openMinute
    this.openMinute = minute
    if (closing === null || minute <= closing || !this.d.gameRunning()) return
    const target = this.d.targets().find((x) => x.source !== 'game')
    const med = target ? minuteMedian(target.samples, closing * 60_000) : null
    if (med === null) return
    try {
      this.store.update((f) => addMinute(f, closing * 60_000, med, this.now()))
    } catch (err) {
      if (!this.errorReported) {
        this.errorReported = true
        this.d.reportError(`${PINGHOURS_FILE}: ${(err as Error).message}`)
      }
    }
  }

  snapshot(): PingHoursSnapshot {
    return { ...pingHoursSummary(prunePingHours(this.store.get(), this.now())), minDays: PINGHOURS_MIN_DAYS, loadError: this.store.loadError }
  }
}
