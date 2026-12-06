/**
 * The game profile engine: keeps game-profiles.json, applies a game's profile when it starts and
 * puts every changed setting back when it closes, on quit, or at the next start after a crash.
 *
 * Rules it keeps:
 *  - Each step goes through `ProfileBackend`, which calls the feature that already owns the setting.
 *  - Each step is written to the change journal BEFORE it is made; a journal that cannot be written
 *    stops that step (it is logged as failed).
 *  - What is on is written to game-profiles.json after every step, so the restore works after a crash.
 *  - A step that is already as wanted, or that the game's anti-cheat blocks, is left alone and logged.
 *  - A step that fails to apply is logged and shown; the other steps still run.
 *  - A step that fails to be put back stays listed as on, so "Try again" can retry it.
 *  - First game wins: while one profile is on (or has steps that could not be put back), another
 *    game's profile is not applied. That is logged and the caller shows a notification.
 *  - Every call runs through one queue, so a game that closes while its start is still running
 *    waits for the start to finish.
 */
import {
  activeProfileStepSchema,
  appendLog,
  chosenKinds,
  createDefaultProfilesFile,
  isEmptyProfile,
  MAX_PROFILES,
  profileSettingsSchema,
  PROFILES_FILE_VERSION,
  profilesFileSchema,
  type ActiveProfile,
  type ActiveProfileStep,
  type ProfileLogEntry,
  type ProfileLogEvent,
  type ProfileSettings,
  type ProfilesFile,
  type ProfilesState,
  type ProfileStepKind
} from '../../shared/profiles'
import type { GateFeature } from '../../shared/acgate'
import type { JournalEntry } from '../../shared/restore'
import type { ChangeRecorder } from '../restore/types'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const PROFILES_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

export const PROFILES_SPEC: VersionedFileSpec<ProfilesFile> = {
  label: 'game-profiles.json',
  version: PROFILES_FILE_VERSION,
  schema: profilesFileSchema,
  migrations: PROFILES_MIGRATIONS,
  createDefault: createDefaultProfilesFile
}

/** The anti-cheat gate feature that covers a step, when there is one. */
export const PROFILE_KIND_GATE: Partial<Record<ProfileStepKind, GateFeature>> = {
  mic: 'mic-engine'
}

// launch: begin
/** Steps that change the game's own process: before a launch from Vizor they wait until the game runs. */
export const PROCESS_BOUND_KINDS: readonly ProfileStepKind[] = ['boost']
// launch: end

export interface GameRef {
  id: string
  name: string
}

/** What a step looks like right now, before it is applied. */
export interface StepPlan {
  /** Already as the profile wants: nothing is changed. */
  already: boolean
  /** The value now, as a fixed code. */
  before: string
  /** The value wanted, as a fixed code. */
  after: string
  /** The value wanted, in words for the log ("1920 x 1080", "Vivid"). */
  afterText: string
}

/** How the engine reaches the features. Tests pass a fake. */
export interface ProfileBackend {
  /** Read the value now and say whether the step is needed. Raises when it cannot be done (a saved picture profile that was deleted). */
  plan(kind: ProfileStepKind, p: ProfileSettings, game: GameRef): Promise<StepPlan>
  /** Make the change. Returns what is needed to put exactly this step back. Raises when it fails. */
  apply(kind: ProfileStepKind, p: ProfileSettings, game: GameRef): Promise<Record<string, unknown>>
  /**
   * Put one step back. `afterRestart` = the app stopped while the step was on (a crash): settings
   * that only live while the app runs are already gone. Returns a note for the log, or null.
   * Raises when it cannot.
   */
  undo(kind: ProfileStepKind, token: Record<string, unknown>, afterRestart: boolean): Promise<string | null>
  /** The value now as a fixed code, for the change journal's History tab. */
  current(kind: ProfileStepKind, token: Record<string, unknown>): Promise<string | null>
}

export interface ProfileEngineDeps {
  filePath: string
  backend: ProfileBackend
  recorder: ChangeRecorder
  now: () => Date
  safeMode: boolean
  log: (line: string) => void
  /** Features the anti-cheat gate decided to skip for this game's run. */
  gateSkipped: (gameId: string) => ReadonlySet<GateFeature>
  /** The state changed (the page reads it again). */
  changed?: () => void
}

/** The result of a game start, for the notification. */
export interface ProfileStartResult {
  applied: number
  failed: { kind: ProfileStepKind; error: string }[]
  /** Not applied because another game's profile is on (its name). */
  busyWith: string | null
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
export const profileTarget = (kind: ProfileStepKind): string => `game profile ${kind}`

export class ProfileEngine {
  private readonly store: VersionedStore<ProfilesFile>
  private chain: Promise<unknown> = Promise.resolve()

  constructor(private readonly d: ProfileEngineDeps) {
    this.store = VersionedStore.open(d.filePath, PROFILES_SPEC)
  }

  // ---- reading ------------------------------------------------------------------------------------------

  state(): ProfilesState {
    const f = this.store.get()
    return { profiles: f.profiles, active: f.active, log: [...f.log].reverse(), loadError: this.store.loadError, safeMode: this.d.safeMode }
  }

  get loadError(): string | null {
    return this.store.loadError
  }

  profileOf(gameId: string): ProfileSettings | null {
    return this.store.get().profiles[gameId] ?? null
  }

  // ---- editing ------------------------------------------------------------------------------------------

  /** Save a game's choices. An empty profile (every step "Don't change") removes it. */
  set(gameId: string, settings: ProfileSettings): ProfilesState {
    if (this.store.loadError) throw new Error(t('profiles.err.broken', { error: this.store.loadError }))
    const parsed = profileSettingsSchema.parse(settings)
    const f = this.store.get()
    if (!isEmptyProfile(parsed) && f.profiles[gameId] === undefined && Object.keys(f.profiles).length >= MAX_PROFILES) {
      throw new Error(t('profiles.err.tooMany', { max: MAX_PROFILES }))
    }
    this.store.update((file) => {
      const rest = Object.fromEntries(Object.entries(file.profiles).filter(([g]) => g !== gameId))
      return { ...file, profiles: isEmptyProfile(parsed) ? rest : { ...rest, [gameId]: parsed } }
    })
    this.d.changed?.()
    return this.state()
  }

  clearLog(): ProfilesState {
    this.store.update((f) => ({ ...f, log: [] }))
    this.d.changed?.()
    return this.state()
  }

  resetBroken(): ProfilesState {
    this.store.resetBroken()
    this.d.changed?.()
    return this.state()
  }

  // ---- the queue ----------------------------------------------------------------------------------------

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private addLog(game: GameRef, event: ProfileLogEvent, kind: ProfileStepKind | null, detail: string | null): void {
    const entry: ProfileLogEntry = { at: this.d.now().toISOString(), gameId: game.id, gameName: game.name.slice(0, 80), event, kind, detail: detail === null ? null : detail.slice(0, 600) }
    this.store.update((f) => ({ ...f, log: appendLog(f.log, [entry]) }))
  }

  private setActive(active: ActiveProfile | null): void {
    this.store.update((f) => ({ ...f, active }))
  }

  // ---- game start -----------------------------------------------------------------------------------------

  /**
   * A game started: apply its profile. Returns null when the game has no profile.
   * launch: `hold` lists steps left for `gameAppeared` (a launch from Vizor, before the game runs).
   */
  gameStarted(game: GameRef, hold: readonly ProfileStepKind[] = []): Promise<ProfileStartResult | null> {
    return this.queue(() => this.startOnce(game, (k) => !hold.includes(k), false))
  }

  // launch: begin
  /** The game launched from Vizor is now running: apply the steps `gameStarted` held back, once. */
  gameAppeared(game: GameRef, held: readonly ProfileStepKind[]): Promise<ProfileStartResult | null> {
    return this.queue(() => this.startOnce(game, (k) => held.includes(k), true))
  }
  // launch: end

  private async startOnce(game: GameRef, pick: (kind: ProfileStepKind) => boolean, more: boolean): Promise<ProfileStartResult | null> {
    if (this.store.loadError) throw new Error(t('profiles.err.broken', { error: this.store.loadError }))
    const profile = this.profileOf(game.id)
    if (!profile || isEmptyProfile(profile)) return null
    const kinds = chosenKinds(profile).filter(pick)
    if (kinds.length === 0) return null
    const f = this.store.get()
    // launch: `more` adds the held steps to this game's profile that is already on
    const own = more && f.active?.gameId === game.id ? f.active : null
    if (f.active && !own) {
      if (f.active.gameId === game.id) return null // the same game seen again while its profile is on
      this.addLog(game, 'busy', null, f.active.gameName)
      this.d.log(`game profiles: ${game.name}: not applied, the profile of ${f.active.gameName} is on`)
      this.d.changed?.()
      return { applied: 0, failed: [], busyWith: f.active.gameName }
    }
    if (!own) this.addLog(game, 'start', null, null)
    const startedAt = own?.startedAt ?? this.d.now().toISOString()
    const skipped = this.d.gateSkipped(game.id)
    const steps: ActiveProfileStep[] = [...(own?.steps ?? [])]
    const before = steps.length
    const failed: { kind: ProfileStepKind; error: string }[] = []
    if (!own) this.setActive({ gameId: game.id, gameName: game.name.slice(0, 80), startedAt, steps: [] })
    for (const kind of kinds) {
      const gate = PROFILE_KIND_GATE[kind]
      if (gate && skipped.has(gate)) {
        this.addLog(game, 'blocked', kind, null)
        continue
      }
      let plan: StepPlan
      try {
        plan = await this.d.backend.plan(kind, profile, game)
      } catch (err) {
        failed.push({ kind, error: msg(err) })
        this.addLog(game, 'apply-failed', kind, msg(err))
        continue
      }
      if (plan.already) {
        this.addLog(game, 'already', kind, plan.afterText)
        continue
      }
      let jid = ''
      try {
        jid = this.d.recorder.begin({
          source: 'profile',
          what: t('profiles.journal.what', { step: t(`profiles.kind.${kind}`), value: plan.afterText, game: game.name }),
          target: profileTarget(kind),
          before: plan.before,
          after: plan.after,
          reversible: 'yes',
          ref: { gameId: game.id, kind }
        })
        const token = await this.d.backend.apply(kind, profile, game)
        this.d.recorder.applied(jid)
        steps.push(activeProfileStepSchema.parse({ kind, before: plan.before.slice(0, 200), after: plan.after.slice(0, 200), token, journalId: jid }))
        this.setActive({ gameId: game.id, gameName: game.name.slice(0, 80), startedAt, steps: [...steps] })
        this.addLog(game, 'applied', kind, plan.afterText)
        this.d.log(`game profiles: ${game.name}: ${kind} -> ${plan.after}`)
      } catch (err) {
        if (jid !== '') this.d.recorder.failed(jid, msg(err))
        failed.push({ kind, error: msg(err) })
        this.addLog(game, 'apply-failed', kind, msg(err))
        this.d.log(`game profiles: ${game.name}: ${kind} failed: ${msg(err)}`)
      }
    }
    if (steps.length === 0) this.setActive(null)
    this.d.changed?.()
    return { applied: steps.length - before, failed, busyWith: null }
  }

  // ---- putting back ---------------------------------------------------------------------------------------

  /** The game closed: put its profile back. Returns what could not be put back (sentences). */
  gameExited(game: GameRef): Promise<string[]> {
    return this.queue(async () => {
      const a = this.store.get().active
      if (!a || a.gameId !== game.id) return []
      return this.leaveOnce(false)
    })
  }

  /** The app is quitting: put back what is on. */
  shutdown(): Promise<string[]> {
    return this.queue(async () => (this.store.get().active ? this.leaveOnce(false) : []))
  }

  /** "Try again" on the page: put back the steps that could not be put back before. */
  retry(): Promise<ProfilesState> {
    return this.queue(async () => {
      if (!this.store.get().active) throw new Error(t('profiles.err.nothingOn'))
      await this.leaveOnce(false)
      return this.state()
    })
  }

  /**
   * Start-up: a profile left on because the app stopped (a crash, Windows shutting down) is put back
   * now. Runs before the process watcher starts. Returns notes and problems for the log.
   */
  recoverOnStartup(): Promise<{ notes: string[]; problems: string[] }> {
    return this.queue(async () => {
      const a = this.store.get().active
      if (!a || this.store.loadError) return { notes: [], problems: [] }
      const problems = await this.leaveOnce(true)
      const notes = problems.length === 0 ? [t('profiles.recover.done', { game: a.gameName })] : []
      return { notes, problems }
    })
  }

  private async leaveOnce(afterRestart: boolean): Promise<string[]> {
    const active = this.store.get().active
    if (!active) return []
    const game: GameRef = { id: active.gameId, name: active.gameName }
    const problems: string[] = []
    const left: ActiveProfileStep[] = []
    for (const step of [...active.steps].reverse()) {
      try {
        const note = await this.d.backend.undo(step.kind, step.token, afterRestart)
        this.d.recorder.reverted('profile', profileTarget(step.kind), { ok: true, ...(note ? { note } : {}) })
        this.addLog(game, afterRestart ? 'recovered' : 'restored', step.kind, note ?? step.before)
      } catch (err) {
        this.d.recorder.reverted('profile', profileTarget(step.kind), { ok: false, error: msg(err) })
        this.addLog(game, 'restore-failed', step.kind, msg(err))
        problems.push(t('profiles.err.restoreStep', { step: t(`profiles.kind.${step.kind}`), game: active.gameName, error: msg(err) }))
        left.unshift(step)
      }
    }
    this.setActive(left.length > 0 ? { ...active, steps: left } : null)
    if (left.length === 0) this.addLog(game, 'end', null, null)
    this.d.log(`game profiles: put back ${active.gameName}${left.length > 0 ? ` (${left.length} step(s) could not be put back)` : ''}`)
    this.d.changed?.()
    return problems
  }

  // ---- restore points (the History tab's Undo and the start-up settle) --------------------------------------

  private stepOf(entry: JournalEntry): ActiveProfileStep | null {
    return this.store.get().active?.steps.find((s) => s.journalId === entry.id) ?? null
  }

  hasRecord(entry: JournalEntry): boolean {
    return this.stepOf(entry) !== null
  }

  async currentFor(entry: JournalEntry): Promise<string | null> {
    const step = this.stepOf(entry)
    if (!step) return null
    return this.d.backend.current(step.kind, step.token)
  }

  /** Put back ONE step from the History tab. The profile stays on for its other steps. */
  undoEntry(entry: JournalEntry): Promise<void> {
    return this.queue(async () => {
      const step = this.stepOf(entry)
      const active = this.store.get().active
      if (!step || !active) throw new Error(t('profiles.err.stepGone'))
      await this.d.backend.undo(step.kind, step.token, false)
      this.addLog({ id: active.gameId, name: active.gameName }, 'restored', step.kind, step.before)
      const rest = active.steps.filter((s) => s.journalId !== entry.id)
      this.setActive(rest.length > 0 ? { ...active, steps: rest } : null)
      this.d.changed?.()
    })
  }
}
