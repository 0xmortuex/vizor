/**
 * mouseaccel: Windows' "Enhance pointer precision" (mouse acceleration) for the current user.
 *
 * Windows keeps it as three numbers, [threshold1, threshold2, acceleration] (SPI_GETMOUSE, stored as
 * MouseThreshold1 / MouseThreshold2 / MouseSpeed under HKCU\Control Panel\Mouse). The setting is on when
 * acceleration is not 0 (Windows' default is 6, 10, 1); unticking it in Mouse settings writes 0, 0, 0.
 *
 * Read for a Doctor row shown only while it is on. "Turn off" writes 0, 0, 0 through SPI_SETMOUSE (applies at
 * once, saved for the user, the open windows are told), journal first; the line's `ref.before` holds the three
 * numbers found, and Undo in Doctor › History writes exactly those back. Safe mode uses an in-memory value.
 */
import { z } from 'zod'
import type { DoctorCheck } from '../../shared/doctor'
import type { JournalEntry } from '../../shared/restore'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import { t } from '../i18n'

export type MouseParams = readonly [number, number, number]

export const ACCEL_TARGET = 'HKCU\\Control Panel\\Mouse'
export const ACCEL_OFF: MouseParams = [0, 0, 0]
const paramsSchema = z.tuple([z.number().int(), z.number().int(), z.number().int()])

export const accelOn = (p: MouseParams): boolean => p[2] !== 0

/** The value in words, the same way for the journal's before / after and the History tab's "now". */
export function paramsText(p: MouseParams): string {
  return t(accelOn(p) ? 'mousecheck.accel.valueOn' : 'mousecheck.accel.valueOff', { values: p.join(', ') })
}

export interface MouseParamsBackend {
  read(): MouseParams
  write(p: MouseParams): void
}

/** An in-memory value (tests and safe mode): the real setting is never touched. Starts at Windows' default (on). */
export class MemoryMouseParams implements MouseParamsBackend {
  constructor(public params: MouseParams = [6, 10, 1]) {}
  read(): MouseParams {
    return this.params
  }
  write(p: MouseParams): void {
    this.params = [p[0], p[1], p[2]]
  }
}

export interface MouseAccelDeps {
  backend: MouseParamsBackend
  recorder: ChangeRecorder
  log: (line: string) => void
  changed?: () => void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const same = (a: MouseParams, b: MouseParams): boolean => a.every((v, i) => v === b[i])

export class MouseAccelService {
  constructor(private readonly d: MouseAccelDeps) {}

  /** The Doctor row while acceleration is on; null while it is off. Raises when the setting cannot be read. */
  doctorCheck(): DoctorCheck | null {
    if (!accelOn(this.d.backend.read())) return null
    return { id: 'mouse-accel', group: 'system', title: t('mousecheck.accel.title'), status: 'warn', detail: t('mousecheck.accel.detail'), todo: t('mousecheck.accel.todo') }
  }

  /** Writes `p` and reads it back. Raises when it did not take. */
  private write(p: MouseParams): void {
    this.d.backend.write(p)
    const now = this.d.backend.read()
    if (!same(now, p)) throw new Error(t('mousecheck.accel.verify', { now: paramsText(now), want: paramsText(p) }))
  }

  /** The Doctor row's "Turn off". Does nothing when it is already off. */
  turnOff(): void {
    const before = this.d.backend.read()
    if (!accelOn(before)) return
    // Raises when the journal cannot be written: then nothing is changed.
    const jid = this.d.recorder.begin({
      source: 'mouseaccel',
      what: t('mousecheck.accel.journal'),
      target: ACCEL_TARGET,
      before: paramsText(before),
      after: paramsText(ACCEL_OFF),
      reversible: 'yes',
      persistent: true,
      ref: { before: [...before] }
    })
    try {
      this.write(ACCEL_OFF)
    } catch (err) {
      this.d.recorder.failed(jid, msg(err))
      this.d.log(`mouseaccel: could not turn it off: ${msg(err)}`)
      throw err
    }
    this.d.recorder.applied(jid)
    this.d.log(`mouseaccel: ${before.join(', ')} -> ${ACCEL_OFF.join(', ')}`)
    this.d.changed?.()
  }

  /** How Doctor › History reads and undoes the change: writes back the three numbers found before it. */
  owner(): RestoreOwner {
    return {
      source: 'mouseaccel',
      current: async () => paramsText(this.d.backend.read()),
      undo: async (e: JournalEntry) => {
        const raw = e.ref?.['before']
        if (raw === undefined) throw new Error(t('doctor.restoreMain.noRef'))
        const before = paramsSchema.parse(raw)
        this.write(before)
        this.d.log(`mouseaccel: put back ${before.join(', ')}`)
        this.d.changed?.()
      }
    }
  }
}
