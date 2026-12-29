/**
 * dlpause: "Pause downloads while I play". Keeps dlpause.json (the switches, what is on now, a short log).
 *
 * At the first game start (switch on, "Windows Update and Store downloads" ticked) it reads
 * DOMaxBackgroundDownloadBandwidth. Only when there is no limit (value absent or 0) does it write the change
 * journal entry, record what is about to be on (so a crash can be undone), and ask the admin helper to set
 * the limit, then read it back. A limit someone else set, or a value of an unexpected type, is left alone.
 *
 * When the last running game closes, when Vizor quits, or at the next start after a crash, it puts back
 * exactly the value it found (or removes the value, and the key when Vizor created it). When the value was
 * changed by someone else meanwhile, that change is kept and said, never overwritten.
 *
 * Steam and Epic are read only (see launchers.ts). Every call runs through one queue.
 */
import {
  appendDlLog,
  createDefaultDlPauseFile,
  DLPAUSE_FILE_VERSION,
  dlPauseFileSchema,
  dlPauseSettingsPatchSchema,
  DO_CAP_KBPS,
  DO_POLICY_KEY,
  DO_VALUE_NAME,
  doStateSchema,
  isOurLimit,
  planFor,
  restoreCommandFor,
  sameState,
  type DlPauseActive,
  type DlPauseEvent,
  type DlPauseFile,
  type DlPauseSettingsPatch,
  type DlPauseSnapshot,
  type DoState
} from '../../shared/dlpause'
import type { JournalEntry } from '../../shared/restore'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { DoPolicyBackend } from './policy'
import type { LauncherReader } from './launchers'
import { t } from '../i18n'

export const DLPAUSE_SPEC: VersionedFileSpec<DlPauseFile> = {
  label: 'dlpause.json',
  version: DLPAUSE_FILE_VERSION,
  schema: dlPauseFileSchema,
  migrations: {},
  createDefault: createDefaultDlPauseFile
}

/** The journal target: the full registry path of the one value. */
export const DLPAUSE_TARGET = `${DO_POLICY_KEY}\\${DO_VALUE_NAME}`

export interface DlPauseDeps {
  filePath: string
  safeMode: boolean
  policy: DoPolicyBackend
  launchers: LauncherReader
  recorder: ChangeRecorder
  now: () => Date
  log: (line: string) => void
  changed?: () => void
  cap?: number
}

export interface GameRef {
  id: string
  name: string
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The value in words, the same way for the journal's before / after and the History tab's "now". */
export function doStateText(s: DoState): string {
  if (s.kind === 'absent') return t('dlpause.value.absent')
  if (s.kind === 'other') return t('dlpause.value.other')
  return s.value === 0 ? t('dlpause.value.zero') : t('dlpause.value.kbps', { n: s.value ?? 0 })
}

export class DlPauseService {
  private readonly store: VersionedStore<DlPauseFile>
  private chain: Promise<unknown> = Promise.resolve()
  /** Games running now (memory only: after a restart the controller tells us again). */
  private readonly running = new Map<string, string>()
  private readonly cap: number

  constructor(private readonly d: DlPauseDeps) {
    this.store = VersionedStore.open(d.filePath, DLPAUSE_SPEC)
    this.cap = d.cap ?? DO_CAP_KBPS
  }

  get loadError(): string | null {
    return this.store.loadError
  }

  active(): DlPauseActive | null {
    return this.store.get().active
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private addLog(event: DlPauseEvent, gameName: string | null, detail: string | null): void {
    this.store.update((f) => ({ ...f, log: appendDlLog(f.log, { at: this.d.now().toISOString(), event, gameName: gameName === null ? null : gameName.slice(0, 120), detail: detail === null ? null : detail.slice(0, 600) }) }))
  }

  private setActive(active: DlPauseActive | null): void {
    this.store.update((f) => ({ ...f, active }))
  }

  // ---- reading ----------------------------------------------------------------------------------------

  async snapshot(): Promise<DlPauseSnapshot> {
    const f = this.store.get()
    let state: DoState | null = null
    let edition: string | null = null
    let stateError: string | null = null
    try {
      const r = await this.d.policy.read()
      state = r.state
      edition = r.edition
    } catch (err) {
      stateError = msg(err)
    }
    const { steam, epic } = await this.d.launchers.read()
    return { settings: f.settings, active: f.active, state, stateError, edition, steam, epic, cap: this.cap, log: [...f.log].reverse(), loadError: this.store.loadError, safeMode: this.d.safeMode }
  }

  // ---- the switches -----------------------------------------------------------------------------------

  /** Save the switches. Turning the feature (or the Windows part) off while the limit is on puts it back now. */
  setSettings(patch: DlPauseSettingsPatch): Promise<DlPauseSnapshot> {
    const p = dlPauseSettingsPatchSchema.parse(patch)
    return this.queue(async () => {
      if (this.store.loadError) throw new Error(t('dlpause.err.broken', { error: this.store.loadError }))
      this.store.update((f) => ({ ...f, settings: { ...f.settings, ...p } }))
      const s = this.store.get().settings
      this.d.log(`dlpause: settings ${JSON.stringify(s)}`)
      if ((!s.enabled || !s.windows) && this.store.get().active) await this.restoreOnce('exit', true)
      this.d.changed?.()
      return this.snapshot()
    })
  }

  async resetBroken(): Promise<DlPauseSnapshot> {
    this.store.resetBroken()
    // The file may have been fine and hold a limit a crashed run left on.
    const problems = await this.recoverOnStartup()
    this.d.changed?.()
    if (problems.length > 0) throw new Error(problems.join(' '))
    return this.snapshot()
  }

  // ---- game start and exit --------------------------------------------------------------------------------

  /** A game runs. Raises (with a plain reason) when the limit could not be set; the caller reports it. */
  gameStarted(game: GameRef): Promise<void> {
    this.running.set(game.id, game.name)
    return this.queue(() => this.startOnce(game))
  }

  private async startOnce(game: GameRef): Promise<void> {
    const f = this.store.get()
    if (!f.settings.enabled || !f.settings.windows) return
    if (!this.running.has(game.id)) return // it closed while waiting in the queue
    if (f.active) return // already on for a game that still runs
    if (this.store.loadError) throw new Error(t('dlpause.err.broken', { error: this.store.loadError }))
    const { state: before } = await this.d.policy.read()
    const plan = planFor(before)
    if (plan !== 'apply') {
      this.addLog(plan, game.name, doStateText(before))
      this.d.log(`dlpause: ${game.name}: left alone, ${DO_VALUE_NAME} is ${JSON.stringify(before)}`)
      this.d.changed?.()
      return
    }
    const want: DoState = { keyExists: true, kind: 'dword', value: this.cap }
    // Raises when the journal cannot be written: then nothing is changed.
    const jid = this.d.recorder.begin({
      source: 'dlpause',
      what: t('dlpause.journal.what', { n: this.cap, game: game.name }),
      target: DLPAUSE_TARGET,
      before: doStateText(before),
      after: doStateText(want),
      reversible: 'yes',
      ref: { before, cap: this.cap }
    })
    const active: DlPauseActive = { gameId: game.id, gameName: game.name.slice(0, 120), startedAt: this.d.now().toISOString(), journalId: jid, cap: this.cap, before, phase: 'applying' }
    this.setActive(active)
    try {
      const r = await this.d.policy.set(this.cap, false)
      if (!isOurLimit(r.after, this.cap)) throw new Error(t('dlpause.err.verify', { now: doStateText(r.after) }))
      this.d.recorder.applied(jid)
      this.setActive({ ...active, phase: 'on' })
      this.addLog('applied', game.name, doStateText(want))
      this.d.log(`dlpause: ${game.name}: ${DO_VALUE_NAME} ${JSON.stringify(before)} -> ${this.cap}`)
    } catch (err) {
      this.d.recorder.failed(jid, msg(err))
      this.addLog('apply-failed', game.name, msg(err))
      this.d.log(`dlpause: ${game.name}: could not set the limit: ${msg(err)}`)
      // Keep the record only when something did change, so the exit (or the next start) puts it back.
      let now: DoState | null = null
      try {
        now = (await this.d.policy.read()).state
      } catch (readErr) {
        this.d.log(`dlpause: reading the value after the failure failed too: ${msg(readErr)}`)
      }
      if (now !== null && sameState(now, before)) this.setActive(null)
      else this.setActive({ ...active, phase: 'on' })
      this.d.changed?.()
      throw new Error(t('dlpause.err.apply', { game: game.name, error: msg(err) }), { cause: err })
    }
    this.d.changed?.()
  }

  /** A game closed: when it was the last one running, put the value back. Returns what could not be put back. */
  gameExited(game: GameRef): Promise<string[]> {
    this.running.delete(game.id)
    return this.queue(async () => {
      if (this.running.size > 0 || !this.store.get().active) return []
      return this.restoreOnce('exit', false)
    })
  }

  /** Vizor quits: put back what is on. */
  shutdown(): Promise<string[]> {
    this.running.clear()
    return this.queue(async () => (this.store.get().active ? this.restoreOnce('exit', false) : []))
  }

  /** Start-up: a limit the last run left on (a crash, Windows shutting down) is put back now. */
  recoverOnStartup(): Promise<string[]> {
    return this.queue(async () => {
      if (this.store.loadError || !this.store.get().active) return []
      return this.restoreOnce('recover', false)
    })
  }

  /**
   * Put the value back as it was. `force` (turning the feature off, History's "restore anyway") also puts it
   * back when someone changed it meanwhile. Returns sentences for what could not be put back.
   */
  private async restoreOnce(why: 'exit' | 'recover', force: boolean): Promise<string[]> {
    const a = this.store.get().active
    if (!a) return []
    try {
      const now = (await this.d.policy.read()).state
      if (sameState(now, a.before)) {
        this.d.recorder.reverted('dlpause', DLPAUSE_TARGET, { ok: true, note: t('dlpause.note.alreadyBack') })
        this.setActive(null)
        this.addLog('already-back', a.gameName, doStateText(now))
        this.d.changed?.()
        return []
      }
      if (!force && !isOurLimit(now, a.cap)) {
        const text = t('dlpause.err.changedSince', { now: doStateText(now), before: doStateText(a.before) })
        this.d.recorder.reverted('dlpause', DLPAUSE_TARGET, { ok: false, error: text })
        this.setActive(null)
        this.addLog('changed-since', a.gameName, doStateText(now))
        this.d.log(`dlpause: ${DO_VALUE_NAME} was changed to ${JSON.stringify(now)} while the limit was on; left as it is`)
        this.d.changed?.()
        return [text]
      }
      await this.putBack(a.before)
      this.d.recorder.reverted('dlpause', DLPAUSE_TARGET, { ok: true, ...(why === 'recover' ? { note: t('dlpause.note.recovered') } : {}) })
      this.setActive(null)
      this.addLog(why === 'recover' ? 'recovered' : 'restored', a.gameName, doStateText(a.before))
      this.d.log(`dlpause: ${DO_VALUE_NAME} put back to ${JSON.stringify(a.before)}${why === 'recover' ? ' (after the app stopped)' : ''}`)
      this.d.changed?.()
      return []
    } catch (err) {
      this.d.recorder.reverted('dlpause', DLPAUSE_TARGET, { ok: false, error: msg(err) })
      this.addLog('restore-failed', a.gameName, msg(err))
      this.d.log(`dlpause: could not put ${DO_VALUE_NAME} back: ${msg(err)}`)
      this.d.changed?.()
      return [t('dlpause.err.restore', { error: msg(err) })]
    }
  }

  /** Write `before` back through the helper and read it back. Raises when it did not take. */
  private async putBack(before: DoState): Promise<void> {
    const cmd = restoreCommandFor(before)
    const r = await this.d.policy.set(cmd.value, cmd.removeEmptyKey)
    if (!sameState(r.after, before)) throw new Error(t('dlpause.err.verifyBack', { now: doStateText(r.after), before: doStateText(before) }))
  }

  // ---- restore points (Doctor > History) ---------------------------------------------------------------------

  private beforeOf(e: JournalEntry): DoState {
    const raw = e.ref?.['before']
    if (raw === undefined) throw new Error(t('doctor.restoreMain.noRef'))
    return doStateSchema.parse(raw)
  }

  /** How Doctor > History reads and undoes this change: through this service. */
  owner(): RestoreOwner {
    return {
      source: 'dlpause',
      current: async () => doStateText((await this.d.policy.read()).state),
      hasRecord: async (e) => this.store.get().active?.journalId === e.id,
      undo: (e) =>
        this.queue(async () => {
          const before = this.beforeOf(e)
          await this.putBack(before)
          if (this.store.get().active?.journalId === e.id) this.setActive(null)
          this.addLog('restored', e.gameName ?? null, doStateText(before))
          this.d.changed?.()
        })
    }
  }
}
