/**
 * Temperatures over the months: one sensor reading every TEMPTREND_SAMPLE_MS while a tracked game runs
 * (app.ts calls `tick`), counted into temp-trend.json by src/shared/temptrend.ts, a Doctor row and the
 * Sessions › Insights card. The reading comes from the overlay's own SensorReader; nothing new is read.
 */
import type { DoctorCheck } from '../../shared/doctor'
import {
  addSample,
  createDefaultTempTrendFile,
  TEMPTREND_FILE,
  TEMPTREND_FILE_VERSION,
  TEMPTREND_MIGRATIONS,
  tempMonths,
  tempTrendCheck,
  tempTrendFileSchema,
  type TempMonth,
  type TempSample,
  type TempTrendFile
} from '../../shared/temptrend'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { fmt, t } from '../i18n'

export const TEMPTREND_SPEC: VersionedFileSpec<TempTrendFile> = {
  label: TEMPTREND_FILE,
  version: TEMPTREND_FILE_VERSION,
  schema: tempTrendFileSchema,
  migrations: TEMPTREND_MIGRATIONS,
  createDefault: createDefaultTempTrendFile
}

export interface TempTrendDeps {
  filePath: string
  /** One reading now; raises with the reason when the sensors cannot be read. */
  read: () => Promise<TempSample>
  now: () => Date
  report: (message: string) => void
}

export class TempTrendService {
  private readonly store: VersionedStore<TempTrendFile>
  private busy = false
  private lastProblem: string | null = null

  constructor(private readonly deps: TempTrendDeps) {
    this.store = VersionedStore.open(deps.filePath, TEMPTREND_SPEC)
  }

  months(): TempMonth[] {
    return tempMonths(this.store.get())
  }

  /** Read once and count the reading; a failed read or write is reported, the next tick tries again. */
  async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const sample = await this.deps.read()
      const before = this.store.get()
      const next = addSample(before, this.deps.now(), sample)
      if (next !== before) this.store.update(() => next)
      this.lastProblem = null
    } catch (err) {
      const message = (err as Error).message
      // said once per distinct problem, not every 30 seconds
      if (message !== this.lastProblem) this.deps.report(t('main.err.tempTrend', { error: message }))
      this.lastProblem = message
    } finally {
      this.busy = false
    }
  }

  doctorCheck(): DoctorCheck | null {
    return tempTrendCheck(t, this.months(), (month, withYear) =>
      fmt().date(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1), withYear ? { month: 'long', year: 'numeric' } : { month: 'long' })
    )
  }
}
