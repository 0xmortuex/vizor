/**
 * pivottools: the Pivot-inspired tools (see src/shared/pivottools.ts). Owns pivottools.json.
 *
 * Resolution keep-or-revert:
 *   track(fn)  -> the mode now is written to pivottools.json and the journal BEFORE the change; then the change;
 *                 when the mode really changed, a RES_CONFIRM_SECONDS countdown starts;
 *   keep()     -> the change stays (the journal entry stays "applied"; History can still undo it);
 *   revert()   -> the exact mode before comes back (also when the countdown runs out, when Vizor closes, and at the
 *                 next start after a crash: `recoverOnStartup`).
 *
 * Eye protection hotkey: registered through the app's recorded shortcuts like every other key.
 *
 * VALORANT: `onProcesses` gets the process names of each process-list poll; while VALORANT runs (and the setting is
 * on) every Vizor global hotkey is released (`ShortcutPause`), and taken back when it closes.
 *
 * Everything that touches Windows is injected: tests and safe mode use fakes.
 */
import {
  createDefaultPivotFile,
  modeText,
  PIVOT_FILE_VERSION,
  pivotFileSchema,
  RES_CONFIRM_SECONDS,
  sameExactMode,
  valorantRunning,
  type PivotFile,
  type PivotState
} from '../../shared/pivottools'
import type { ExactMode, ScreenState } from '../../shared/screen'
import { normalizeAccelerator, prettyAccelerator, reservedReason } from '../../shared/sound-hotkeys'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const PIVOT_SPEC: VersionedFileSpec<PivotFile> = {
  label: 'pivottools.json',
  version: PIVOT_FILE_VERSION,
  schema: pivotFileSchema,
  migrations: {},
  createDefault: createDefaultPivotFile
}

/** The journal target of a resolution change (one main display). */
export const RES_TARGET = 'main display mode'

export interface ResolutionLike {
  exactNow(): ExactMode
  restore(mode: ExactMode): ScreenState
}

export interface ShortcutPause {
  pause(): void
  /** Returns the keys Windows refused when they were registered again. */
  resume(): string[]
  isPaused(): boolean
}

export interface PivotDeps {
  filePath: string
  safeMode: boolean
  resolution: ResolutionLike
  recorder: ChangeRecorder
  registrar: { register(accelerator: string, callback: () => void): boolean; unregister(accelerator: string): void }
  shortcuts: ShortcutPause
  /** A reason no hotkey is registered (safe mode), or null. */
  hotkeysOff: string | null
  /** Every other Vizor key, for the clash check. */
  otherKeys: () => { name: string; accelerator: string }[]
  /** Eye protection on or off (the Screen page's own setter). */
  toggleEye: () => Promise<void>
  /** A line in the notification centre. */
  notify: (title: string, body: string) => void
  changed: (s: PivotState) => void
  /** A failure nobody is waiting for (the countdown ran out and putting back failed, the hotkey). */
  report: (message: string) => void
  log: (line: string) => void
  now: () => Date
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

export class PivotToolsService {
  private readonly store: VersionedStore<PivotFile>
  private timer: unknown = null
  private deadline = 0
  private eyeProblem: string | null = null
  private registeredEye: string | null = null
  private valorant: boolean | null = null

  constructor(private readonly d: PivotDeps) {
    this.store = VersionedStore.open(d.filePath, PIVOT_SPEC)
  }

  state(): PivotState {
    const f = this.store.get()
    const p = f.pendingRes
    return {
      eyeHotkey: f.eyeHotkey,
      eyeHotkeyProblem: this.eyeProblem,
      valorantPause: f.valorantPause,
      valorantRunning: this.valorant,
      hotkeysPaused: this.d.shortcuts.isPaused(),
      pending: p === null ? null : { before: p.before, after: p.after, deadline: this.deadline },
      safeMode: this.d.safeMode,
      loadError: this.store.loadError
    }
  }

  private emit(): PivotState {
    const s = this.state()
    this.d.changed(s)
    return s
  }

  resetBroken(): PivotState {
    this.store.resetBroken()
    return this.emit()
  }

  // ---- resolution keep-or-revert -----------------------------------------------------------------------------

  /**
   * Run one resolution change from the Screen page under the countdown. `wanted` is what was asked for, in words
   * (for the journal line). A change made during a running countdown keeps the first "before".
   */
  track(wanted: string, change: () => ScreenState): ScreenState {
    if (this.store.loadError !== null) throw new Error(t('pivottools.res.fileBroken', { error: this.store.loadError }))
    const running = this.store.get().pendingRes
    const before = running?.before ?? this.d.resolution.exactNow()
    let journalId = running?.journalId ?? null
    if (running === null) {
      journalId = this.d.recorder.begin({
        source: 'resolution',
        what: `Changed the screen resolution to ${wanted}`,
        target: RES_TARGET,
        before: modeText(before),
        after: wanted,
        reversible: 'yes',
        persistent: true,
        ref: { before }
      })
      this.store.update((f) => ({ ...f, pendingRes: { before, after: null, at: this.d.now().toISOString(), journalId: journalId as string } }))
    }
    let result: ScreenState
    try {
      result = change()
    } catch (err) {
      if (running === null) {
        this.d.recorder.failed(journalId as string, (err as Error).message)
        this.store.update((f) => ({ ...f, pendingRes: null }))
      }
      this.emit()
      throw err
    }
    const after = this.d.resolution.exactNow()
    if (sameExactMode(before, after)) {
      // Nothing changed (or it came back to where it was): nothing to confirm.
      if (running === null) this.d.recorder.discard(journalId as string)
      else this.d.recorder.reverted('resolution', RES_TARGET, { ok: true, note: 'Back to the mode before' })
      this.stopTimer()
      this.store.update((f) => ({ ...f, pendingRes: null }))
      this.emit()
      return result
    }
    if (running === null) this.d.recorder.applied(journalId as string)
    this.d.recorder.amended('resolution', RES_TARGET, { what: `Changed the screen resolution to ${wanted}`, after: modeText(after) })
    this.store.update((f) => ({ ...f, pendingRes: f.pendingRes === null ? null : { ...f.pendingRes, after } }))
    this.startTimer()
    this.d.log(`pivottools: resolution ${modeText(before)} -> ${modeText(after)}, waiting ${RES_CONFIRM_SECONDS} s for Keep`)
    this.emit()
    return result
  }

  private startTimer(): void {
    this.stopTimer()
    this.deadline = this.d.now().getTime() + RES_CONFIRM_SECONDS * 1000
    this.timer = this.d.setTimer(() => {
      this.timer = null
      try {
        this.revert('timeout')
      } catch (err) {
        this.d.report((err as Error).message)
      }
    }, RES_CONFIRM_SECONDS * 1000)
  }

  private stopTimer(): void {
    if (this.timer !== null) this.d.clearTimer(this.timer)
    this.timer = null
    this.deadline = 0
  }

  /** "Keep": the change stays. */
  keep(): PivotState {
    const p = this.store.get().pendingRes
    if (p === null) throw new Error(t('pivottools.res.nothingPending'))
    this.stopTimer()
    this.store.update((f) => ({ ...f, pendingRes: null }))
    this.d.log(`pivottools: resolution ${p.after ? modeText(p.after) : '?'} kept`)
    return this.emit()
  }

  /**
   * Put back the mode before the change. Raises with the reason when Windows refuses (the pending change is
   * forgotten either way, so it is never tried again and again).
   */
  revert(why: 'button' | 'timeout' | 'quit' | 'startup'): PivotState {
    const p = this.store.get().pendingRes
    if (p === null) throw new Error(t('pivottools.res.nothingPending'))
    this.stopTimer()
    const note = t(`pivottools.res.why.${why}`)
    try {
      this.d.resolution.restore(p.before)
    } catch (err) {
      const error = (err as Error).message
      this.store.update((f) => ({ ...f, pendingRes: null }))
      this.d.recorder.reverted('resolution', RES_TARGET, { ok: false, error })
      this.d.log(`pivottools: putting back ${modeText(p.before)} failed (${why}): ${error}`)
      this.emit()
      throw new Error(t('pivottools.res.revertFailed', { mode: modeText(p.before), error }), { cause: err })
    }
    this.store.update((f) => ({ ...f, pendingRes: null }))
    this.d.recorder.reverted('resolution', RES_TARGET, { ok: true, note })
    this.d.log(`pivottools: resolution put back to ${modeText(p.before)} (${why})`)
    if (why === 'timeout' || why === 'startup') this.d.notify(t('pivottools.res.revertedTitle'), t('pivottools.res.revertedBody', { mode: modeText(p.before), why: note }))
    return this.emit()
  }

  /** At app start: a change still waiting for Keep (Vizor stopped during the countdown) is put back. */
  recoverOnStartup(): void {
    if (this.store.loadError !== null || this.store.get().pendingRes === null) return
    this.revert('startup')
  }

  /** Vizor is closing: a change still waiting for Keep is put back. */
  onQuit(): void {
    if (this.store.loadError !== null || this.store.get().pendingRes === null) return
    this.revert('quit')
  }

  /** History's Undo for a resolution entry: the mode it recorded as "before". */
  owner(): RestoreOwner {
    return {
      source: 'resolution',
      current: async () => modeText(this.d.resolution.exactNow()),
      // No record is kept once a change is kept: the journal compares the mode now with before / after.
      hasRecord: async () => null,
      undo: async (e) => {
        if (this.store.get().pendingRes !== null) {
          this.revert('button')
          return
        }
        const before = (e.ref as { before?: ExactMode } | undefined)?.before
        if (!before) throw new Error(t('pivottools.res.noBefore'))
        this.d.resolution.restore(before)
        this.d.recorder.reverted('resolution', RES_TARGET, { ok: true, note: t('pivottools.res.why.button') })
      }
    }
  }

  // ---- eye protection hotkey ---------------------------------------------------------------------------------

  private checkKey(accel: string): string | null {
    const reserved = reservedReason(accel, t)
    if (reserved) return reserved
    const n = normalizeAccelerator(accel)
    const hit = this.d.otherKeys().find((o) => normalizeAccelerator(o.accelerator) === n)
    return hit ? t('pivottools.eye.keyUsedBy', { key: prettyAccelerator(accel), name: hit.name }) : null
  }

  setEyeHotkey(accelerator: string | null): PivotState {
    if (accelerator !== null) {
      const reason = this.checkKey(accelerator)
      if (reason) throw new Error(reason)
    }
    this.store.update((f) => ({ ...f, eyeHotkey: accelerator }))
    this.applyHotkey()
    return this.emit()
  }

  /** (Re-)register the key. Call after anything that clears every global shortcut. */
  applyHotkey(): void {
    if (this.registeredEye !== null) this.d.registrar.unregister(this.registeredEye)
    this.registeredEye = null
    this.eyeProblem = null
    const key = this.store.get().eyeHotkey
    if (key === null) return
    if (this.d.hotkeysOff !== null) {
      this.eyeProblem = this.d.hotkeysOff
      return
    }
    const ok = this.d.registrar.register(key, () => {
      this.d.toggleEye().catch((err: unknown) => this.d.report(t('pivottools.eye.toggleFailed', { error: (err as Error).message })))
    })
    if (ok) this.registeredEye = key
    else this.eyeProblem = t('pivottools.eye.keyTaken', { key: prettyAccelerator(key) })
  }

  /** For the other features' clash checks. */
  ownHotkeysNamed(): { name: string; accelerator: string }[] {
    const k = this.store.get().eyeHotkey
    return k === null ? [] : [{ name: t('pivottools.eye.hotkeyName'), accelerator: k }]
  }

  // ---- VALORANT ----------------------------------------------------------------------------------------------

  setValorantPause(on: boolean): PivotState {
    this.store.update((f) => ({ ...f, valorantPause: on }))
    this.syncPause()
    return this.emit()
  }

  /** Each process-list poll. */
  onProcesses(names: readonly string[]): void {
    const running = valorantRunning(names)
    if (running === this.valorant) return
    this.valorant = running
    this.syncPause()
    this.emit()
  }

  private syncPause(): void {
    const want = this.valorant === true && this.store.get().valorantPause
    const paused = this.d.shortcuts.isPaused()
    if (want && !paused) {
      this.d.shortcuts.pause()
      this.d.log('pivottools: VALORANT is running, Vizor hotkeys released')
      this.d.notify(t('pivottools.val.pausedTitle'), t('pivottools.val.pausedBody'))
    } else if (!want && paused) {
      const refused = this.d.shortcuts.resume()
      this.d.log(`pivottools: Vizor hotkeys registered again${refused.length > 0 ? `; refused: ${refused.join(', ')}` : ''}`)
      this.d.notify(t('pivottools.val.resumedTitle'), refused.length > 0 ? t('pivottools.val.resumedRefused', { keys: refused.map(prettyAccelerator).join(', ') }) : t('pivottools.val.resumedBody'))
    }
  }
}
