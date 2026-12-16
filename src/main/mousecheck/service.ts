/**
 * Mouse and controller check: keeps the last mouse test (mouse-check.json, measured in the renderer, see
 * src/shared/mousecheck.ts), turns it into a Doctor row, and lists the connected XInput controllers (read
 * only, through the same PadSource as the quick panel). The controller test reads a slot from the renderer
 * while a step runs (`padRead`); its result is kept beside the mouse test and is a second Doctor row.
 */
import type { DoctorCheck } from '../../shared/doctor'
import {
  createDefaultMouseCheckFile,
  MOUSE_WARN_HZ,
  MOUSECHECK_FILE,
  MOUSECHECK_FILE_VERSION,
  MOUSECHECK_MIGRATIONS,
  mouseCheckFileSchema,
  stickDrifts,
  suggestedDeadzone,
  triggerFull,
  type MouseCheckFile,
  type MouseCheckState,
  type MouseRate,
  type PadResult
} from '../../shared/mousecheck'
import type { PadRaw } from '../../shared/qp-pad'
import { QP_PAD_SLOTS } from '../../shared/qp-pad'
import type { PadSource } from '../quickpanel/pad-service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { fmt, t } from '../i18n'

export const MOUSECHECK_SPEC: VersionedFileSpec<MouseCheckFile> = {
  label: MOUSECHECK_FILE,
  version: MOUSECHECK_FILE_VERSION,
  schema: mouseCheckFileSchema,
  migrations: MOUSECHECK_MIGRATIONS,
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
    const f = this.store.get()
    return { last: f.last, pad: f.pad, loadError: this.store.loadError }
  }

  /** Keep a finished test. Raises when mouse-check.json cannot be read or written. */
  save(rate: MouseRate): MouseCheckState {
    this.store.update((f) => ({ ...f, last: { ...rate, at: this.deps.now().toISOString() } }))
    this.deps.log(`mousecheck: ${rate.hz} Hz, jitter ${rate.jitterMs} ms (${rate.samples} intervals)`)
    return this.state()
  }

  /** Keep a finished controller test. Raises when mouse-check.json cannot be read or written. */
  savePad(result: PadResult): MouseCheckState {
    this.store.update((f) => ({ ...f, pad: { ...result, at: this.deps.now().toISOString() } }))
    const { left: l, right: r } = result
    this.deps.log(`mousecheck: controller drift L ${l.driftPct}% R ${r.driftPct}%, reach L ${l.reachPct}% R ${r.reachPct}%, triggers ${result.lt}% / ${result.rt}%`)
    return this.state()
  }

  /** One controller slot now, null when nothing is connected there. Raises when XInput cannot be read. */
  padRead(slot: number): PadRaw | null {
    return this.deps.pads.read(slot)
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

  /** The controller test row; null when mouse-check.json cannot be read (the mouse row already says so). */
  padDoctorCheck(): DoctorCheck | null {
    const id = 'pad-check'
    const group = 'game-ready'
    const title = t('mousecheck.doc.padTitle')
    const s = this.state()
    if (s.loadError) return null
    if (s.pad === null) return { id, group, title, status: 'pass', info: true, detail: t('mousecheck.doc.padNotTested'), todo: null } // not tested is not a fault
    const p = s.pad
    const at = fmt().date(new Date(p.at), { year: 'numeric', month: 'short', day: 'numeric' })
    const problems: string[] = []
    for (const [stick, name] of [
      [p.left, t('mousecheck.ui.leftStick')],
      [p.right, t('mousecheck.ui.rightStick')]
    ] as const) {
      if (stickDrifts(stick)) problems.push(t('mousecheck.doc.padDrift', { stick: name, pct: stick.driftPct, deadzone: suggestedDeadzone(stick.driftPct) }))
    }
    for (const [v, name] of [
      [p.lt, t('mousecheck.ui.lt')],
      [p.rt, t('mousecheck.ui.rt')]
    ] as const) {
      if (!triggerFull(v)) problems.push(t('mousecheck.doc.padTrigger', { trigger: name, pct: v }))
    }
    if (problems.length > 0) return { id, group, title, status: 'warn', detail: t('mousecheck.doc.padProblems', { at, problems: problems.join(' ') }), todo: t('mousecheck.doc.padTodo') }
    return { id, group, title, status: 'pass', detail: t('mousecheck.doc.padOk', { at }), todo: null }
  }
}
