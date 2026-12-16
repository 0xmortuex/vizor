/**
 * Mouse and controller check: keeps the last mouse test (mouse-check.json, measured in the renderer, see
 * src/shared/mousecheck.ts), turns it into a Doctor row, and lists the connected XInput controllers (read
 * only, through the same PadSource as the quick panel).
 */
import type { DoctorCheck } from '../../shared/doctor'
import { createDefaultMouseCheckFile, MOUSE_WARN_HZ, MOUSECHECK_FILE, MOUSECHECK_FILE_VERSION, mouseCheckFileSchema, type MouseCheckFile, type MouseCheckState, type MouseRate } from '../../shared/mousecheck'
import { QP_PAD_SLOTS } from '../../shared/qp-pad'
import type { PadSource } from '../quickpanel/pad-service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { fmt, t } from '../i18n'

export const MOUSECHECK_SPEC: VersionedFileSpec<MouseCheckFile> = {
  label: MOUSECHECK_FILE,
  version: MOUSECHECK_FILE_VERSION,
  schema: mouseCheckFileSchema,
  migrations: {},
  createDefault: createDefaultMouseCheckFile
}

export interface MouseCheckDeps {
  filePath: string
  pads: PadSource
  now: () => Date
  log: (line: string) => void
}

export class MouseCheckService {
  private readonly store: VersionedStore<MouseCheckFile>

  constructor(private readonly deps: MouseCheckDeps) {
    this.store = VersionedStore.open(deps.filePath, MOUSECHECK_SPEC)
  }

  state(): MouseCheckState {
    return { last: this.store.get().last, loadError: this.store.loadError }
  }

  /** Keep a finished test. Raises when mouse-check.json cannot be read or written. */
  save(rate: MouseRate): MouseCheckState {
    this.store.update((f) => ({ ...f, last: { ...rate, at: this.deps.now().toISOString() } }))
    this.deps.log(`mousecheck: ${rate.hz} Hz, jitter ${rate.jitterMs} ms (${rate.samples} intervals)`)
    return this.state()
  }

  /** The XInput slots (0-3) with a controller connected. Raises when XInput cannot be read. */
  pads(): number[] {
    return QP_PAD_SLOTS.filter((slot) => this.deps.pads.read(slot) !== null)
  }

  doctorCheck(): DoctorCheck {
    const id = 'mouse-check'
    const group = 'game-ready'
    const title = t('mousecheck.doc.title')
    const s = this.state()
    if (s.loadError) return { id, group, title, status: 'warn', detail: t('mousecheck.doc.loadError', { error: s.loadError }), todo: t('mousecheck.doc.loadErrorTodo') }
    if (s.last === null) return { id, group, title, status: 'pass', info: true, detail: t('mousecheck.doc.notTested'), todo: null } // not tested is not a fault
    const at = fmt().date(new Date(s.last.at), { year: 'numeric', month: 'short', day: 'numeric' })
    const hz = fmt().number(s.last.hz)
    if (s.last.hz < MOUSE_WARN_HZ) return { id, group, title, status: 'warn', detail: t('mousecheck.doc.low', { hz, at }), todo: t('mousecheck.doc.lowTodo') }
    return { id, group, title, status: 'pass', detail: t('mousecheck.doc.ok', { hz, at }), todo: null }
  }
}
