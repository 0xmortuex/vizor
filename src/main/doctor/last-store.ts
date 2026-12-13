/** The last Doctor result ({at, counts}) in doctor-last.json, for the live bar. Never runs the Doctor. */
import fs from 'node:fs'
import { z } from 'zod'
import type { DoctorLast, DoctorReport } from '../../shared/doctor'
import { InvalidDataFileError, readJsonFile, writeJsonFile } from '../json-file'

export const DOCTOR_LAST_FILE = 'doctor-last.json'

const count = z.number().int().nonnegative()
const doctorLastSchema = z.object({ at: z.string(), counts: z.object({ pass: count, warn: count, fail: count }) })

export class DoctorLastStore {
  private value: DoctorLast | null

  /** A broken file is kept as a `.broken-<ms>` copy and logged (as mic.json is); the store then starts empty. */
  constructor(
    private readonly file: string,
    private readonly push: (last: DoctorLast) => void,
    logError: (line: string) => void
  ) {
    try {
      this.value = readJsonFile(file, doctorLastSchema)
    } catch (err) {
      if (!(err instanceof InvalidDataFileError)) throw err
      const copy = `${file}.broken-${Date.now()}`
      fs.renameSync(file, copy)
      logError(`${DOCTOR_LAST_FILE} was not valid (${err.message}); it is kept as ${copy}`)
      this.value = null
    }
  }

  get(): DoctorLast | null {
    return this.value
  }

  /** Save the report's time and counts, then push them to the window. */
  record(report: DoctorReport): void {
    const last: DoctorLast = { at: report.at, counts: { pass: report.counts.pass, warn: report.counts.warn, fail: report.counts.fail } }
    writeJsonFile(this.file, last)
    this.value = last
    this.push(last)
  }
}
