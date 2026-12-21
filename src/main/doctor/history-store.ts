/**
 * Every finished Doctor scan, newest first (the last DOCTOR_HISTORY_MAX), in doctor-history.json: the Doctor page
 * opens on the newest without scanning, its History tab lists them, and the live bar shows the newest counts.
 * Never runs the Doctor.
 */
import fs from 'node:fs'
import { z } from 'zod'
import { CHECK_GROUP_LABELS, type CheckGroup, type DoctorLast, type DoctorReport } from '../../shared/doctor'
import { InvalidDataFileError, readJsonFile, writeJsonFile } from '../json-file'

export const DOCTOR_HISTORY_FILE = 'doctor-history.json'
export const DOCTOR_HISTORY_MAX = 50
/** The file's format version (it is in the backup: doctor/data-files.ts). */
export const DOCTOR_HISTORY_VERSION = 1

const status = z.enum(['pass', 'warn', 'fail'])
const group = z.enum(Object.keys(CHECK_GROUP_LABELS) as [CheckGroup, ...CheckGroup[]])
const count = z.number().int().nonnegative()
const reportSchema = z.object({
  at: z.string(),
  appVersion: z.string(),
  safeMode: z.boolean(),
  checks: z.array(
    z.object({
      id: z.string(),
      group,
      title: z.string(),
      status,
      detail: z.string(),
      todo: z.string().nullable(),
      info: z.boolean().optional(),
      shown: z.boolean().optional(),
      source: z.string().optional()
    })
  ),
  counts: z.object({ pass: count, warn: count, fail: count }),
  restoreStaged: z.boolean()
})
export const doctorHistoryFileSchema = z.object({ version: z.literal(DOCTOR_HISTORY_VERSION), reports: z.array(reportSchema) })

const summary = (r: DoctorReport): DoctorLast => ({ at: r.at, counts: { pass: r.counts.pass, warn: r.counts.warn, fail: r.counts.fail } })

export class DoctorHistoryStore {
  private reports: DoctorReport[]

  /** A broken file is kept as a `.broken-<ms>` copy and logged (as mic.json is); the history then starts empty. */
  constructor(
    private readonly file: string,
    private readonly push: (last: DoctorLast) => void,
    logError: (line: string) => void
  ) {
    try {
      this.reports = (readJsonFile(file, doctorHistoryFileSchema)?.reports ?? []).slice(0, DOCTOR_HISTORY_MAX) // a longer (edited) file is trimmed, not rejected
    } catch (err) {
      if (!(err instanceof InvalidDataFileError)) throw err
      const copy = `${file}.broken-${Date.now()}`
      fs.renameSync(file, copy)
      logError(`${DOCTOR_HISTORY_FILE} was not valid (${err.message}); it is kept as ${copy}`)
      this.reports = []
    }
  }

  /** The newest scan's time and counts; null when the Doctor never ran. */
  get(): DoctorLast | null {
    const r = this.reports[0]
    return r ? summary(r) : null
  }

  /** Every kept scan's time and counts, newest first. */
  list(): DoctorLast[] {
    return this.reports.map(summary)
  }

  /** One kept scan in full: by its time, or the newest when `at` is null. Null when there is none. */
  report(at: string | null): DoctorReport | null {
    return (at === null ? this.reports[0] : this.reports.find((r) => r.at === at)) ?? null
  }

  /**
   * Keep the scan (dropping the oldest past DOCTOR_HISTORY_MAX), save, then push its counts to the window. `at` is the
   * scan's id: a scan started in the same millisecond as a kept one replaces it, so lookups and list keys stay unique.
   */
  record(report: DoctorReport): void {
    const next = [report, ...this.reports.filter((r) => r.at !== report.at)].slice(0, DOCTOR_HISTORY_MAX)
    writeJsonFile(this.file, { version: DOCTOR_HISTORY_VERSION, reports: next })
    this.reports = next
    this.push(summary(report))
  }
}
