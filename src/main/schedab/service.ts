/**
 * schedab: the scheduling presets. Applies a preset (Win32PrioritySeparation) through the admin helper, journal
 * first, and puts back exactly the value found before Vizor's first change.
 *
 * There is no data file of its own: the change journal is the record. The first change writes ONE persistent
 * journal line whose `ref.before` holds the value found then; later presets amend that line (its `after`), so
 * the original is never lost however many presets are tried. Choosing the original again, or Undo (here or in
 * Doctor › History), writes that value back and settles the line. A value of another type than a number is
 * never changed. Every call runs through one queue.
 */
import {
  SCHED_PRESET_IDS, // drift
  SCHED_TARGET,
  hex,
  presetById,
  presetOf,
  presetState,
  sameSched,
  schedStateSchema,
  type SchedPresetId,
  type SchedSnapshot,
  type SchedState
} from '../../shared/schedab'
import { isUndoable, type JournalEntry } from '../../shared/restore'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import type { SchedBackend } from './registry'
import { t } from '../i18n'

export interface SchedDeps {
  backend: SchedBackend
  recorder: ChangeRecorder
  /** The journal's entries, oldest first. */
  journalEntries: () => readonly JournalEntry[]
  safeMode: boolean
  log: (line: string) => void
  changed?: () => void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The value in words, the same way for the journal's before / after and the History tab's "now". */
export function schedStateText(s: SchedState): string {
  if (s.kind === 'absent') return t('schedab.value.absent')
  if (s.kind === 'other') return t('schedab.value.other')
  const v = s.value ?? 0
  return t('schedab.value.dword', { hex: hex(v), n: v })
}

export class SchedService {
  private chain: Promise<unknown> = Promise.resolve()
  /** Set by the A/B test: while it runs, a preset or Undo from the page is refused with this reason. */
  private guard: () => string | null = () => null

  constructor(private readonly d: SchedDeps) {}

  setGuard(fn: () => string | null): void {
    this.guard = fn
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private checkGuard(): void {
    const why = this.guard()
    if (why) throw new Error(why)
  }

  // ---- the journal line -------------------------------------------------------------------------------

  /** The newest line for this value that is still in effect (or whose outcome was never written). */
  activeLine(): JournalEntry | null {
    const entries = this.d.journalEntries()
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i] as JournalEntry
      if (e.source !== 'schedab' || e.target !== SCHED_TARGET) continue
      if (isUndoable(e) || e.status === 'pending') return e
    }
    return null
  }

  private beforeOf(e: JournalEntry): SchedState {
    const raw = e.ref?.['before']
    if (raw === undefined) throw new Error(t('doctor.restoreMain.noRef'))
    return schedStateSchema.parse(raw)
  }

  // ---- reading ----------------------------------------------------------------------------------------

  read(): Promise<SchedState> {
    return this.d.backend.read()
  }

  /** The value before Vizor's first change; the value now when no change of Vizor is in effect. */
  async original(): Promise<SchedState> {
    const line = this.activeLine()
    return line ? this.beforeOf(line) : this.d.backend.read()
  }

  async snapshot(): Promise<Omit<SchedSnapshot, 'ab'>> {
    let state: SchedState | null = null
    let readError: string | null = null
    try {
      state = await this.d.backend.read()
    } catch (err) {
      readError = msg(err)
    }
    const line = this.activeLine()
    const original = line ? this.beforeOf(line) : state
    return {
      state,
      readError,
      original,
      changed: line !== null,
      journalId: line?.id ?? null,
      preset: state && original ? presetOf(state, original) : null,
      safeMode: this.d.safeMode
    }
  }

  // ---- changing -----------------------------------------------------------------------------------------

  /** The page's preset buttons. */
  applyPreset(id: SchedPresetId): Promise<void> {
    presetById(id)
    return this.queue(async () => {
      this.checkGuard()
      const original = await this.original()
      await this.setTo(presetState(id, original), id)
    })
  }

  /** The A/B test's switches (it holds the guard itself). `preset` names the change in the journal. */
  switchTo(target: SchedState, preset: SchedPresetId): Promise<void> {
    return this.queue(() => this.setTo(target, preset))
  }

  /** Undo: the value before Vizor's first change, exactly. */
  undo(): Promise<void> {
    return this.queue(async () => {
      this.checkGuard()
      const line = this.activeLine()
      if (!line) throw new Error(t('schedab.err.nothingToUndo'))
      await this.putBackLine(line)
    })
  }

  private whatFor(preset: SchedPresetId, target: SchedState): string {
    return t('schedab.journal.what', { name: t(`schedab.preset.${preset}.name`), value: schedStateText(target) })
  }

  private async setTo(target: SchedState, preset: SchedPresetId): Promise<void> {
    if (target.kind === 'other') throw new Error(t('schedab.err.otherType'))
    const now = await this.d.backend.read()
    if (now.kind === 'other') throw new Error(t('schedab.err.otherType'))
    const line = this.activeLine()
    if (line) {
      const original = this.beforeOf(line)
      if (sameSched(target, original)) {
        await this.putBackLine(line)
        return
      }
      if (!sameSched(now, target)) await this.write(target)
      this.d.recorder.amended('schedab', SCHED_TARGET, { what: this.whatFor(preset, target), after: schedStateText(target) })
      this.d.log(`schedab: ${schedStateText(now)} -> ${schedStateText(target)} (${preset}; original ${schedStateText(original)})`)
      this.d.changed?.()
      return
    }
    if (sameSched(now, target)) return
    // Raises when the journal cannot be written: then nothing is changed.
    const jid = this.d.recorder.begin({
      source: 'schedab',
      what: this.whatFor(preset, target),
      target: SCHED_TARGET,
      before: schedStateText(now),
      after: schedStateText(target),
      reversible: 'yes',
      persistent: true,
      ref: { before: now }
    })
    try {
      await this.write(target)
    } catch (err) {
      this.d.recorder.failed(jid, msg(err))
      this.d.log(`schedab: could not set ${schedStateText(target)}: ${msg(err)}`)
      this.d.changed?.()
      throw err
    }
    this.d.recorder.applied(jid)
    this.d.log(`schedab: ${schedStateText(now)} -> ${schedStateText(target)} (${preset})`)
    this.d.changed?.()
  }

  /** Writes `target` through the helper and checks what it reads back. Raises when it did not take. */
  private async write(target: SchedState): Promise<void> {
    const r = await this.d.backend.set(target.kind === 'dword' ? target.value : null)
    if (!sameSched(r.after, target)) throw new Error(t('schedab.err.verify', { now: schedStateText(r.after), want: schedStateText(target) }))
  }

  private async putBackLine(line: JournalEntry): Promise<void> {
    const original = this.beforeOf(line)
    try {
      const now = await this.d.backend.read()
      if (!sameSched(now, original)) await this.write(original)
    } catch (err) {
      this.d.recorder.reverted('schedab', SCHED_TARGET, { ok: false, error: msg(err) })
      this.d.log(`schedab: could not put ${schedStateText(original)} back: ${msg(err)}`)
      this.d.changed?.()
      throw new Error(t('schedab.err.restore', { error: msg(err) }), { cause: err })
    }
    this.d.recorder.reverted('schedab', SCHED_TARGET, { ok: true })
    this.d.log(`schedab: put back ${schedStateText(original)}`)
    this.d.changed?.()
  }

  // drift: begin
  /** drift: the reason a check or a re-apply must wait (the A/B test switches the value), or null. */
  busyReason(): string | null {
    return this.guard()
  }

  /**
   * drift: write the value a journal line says Vizor set again (Windows put another one in), through the
   * helper, and read it back. The value is found among the presets of the line's original, never guessed.
   */
  reapplyFor(e: JournalEntry): Promise<void> {
    return this.queue(async () => {
      this.checkGuard()
      const original = this.beforeOf(e)
      const target = SCHED_PRESET_IDS.map((id) => presetState(id, original)).find((s) => schedStateText(s) === e.after)
      if (!target || target.kind === 'other') throw new Error(t('drift.err.schedValue', { after: e.after }))
      await this.write(target)
      this.d.log(`schedab: ${schedStateText(target)} written again (drift)`)
      this.d.changed?.()
    })
  }
  // drift: end

  // ---- restore points (Doctor > History) --------------------------------------------------------------

  /** How Doctor › History reads and undoes this change: through this service (the journal settles the line itself). */
  owner(): RestoreOwner {
    return {
      source: 'schedab',
      current: async () => schedStateText(await this.d.backend.read()),
      undo: (e) =>
        this.queue(async () => {
          this.checkGuard()
          const before = this.beforeOf(e)
          await this.write(before)
          this.d.changed?.()
        })
    }
  }
}
