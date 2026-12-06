/**
 * Play from Vizor. One launch at a time waits for its game:
 *   preparing  the game's start steps are applied first (the controller's own start, so profiles,
 *              boost and the rest go through their existing paths)
 *   starting   the store or program was asked to start the game
 *   slow       the game has not appeared after two minutes: the preparation stays, "Undo the
 *              preparation" puts it all back
 *   playing    detection saw the game and took over; closing the game puts everything back once
 * A second Play while one launch is still waiting is refused with the reason.
 */
import { createDefaultLaunchFile, commandText, isWaiting, LAUNCH_FILE_VERSION, LAUNCH_TIMEOUT_MS, launchExePathSchema, launchFileSchema, MAX_LAUNCH_LOG, MAX_LAUNCH_RUNS, type LaunchCommand, type LaunchFile, type LaunchPhase, type LaunchPlayResult, type LaunchRun, type LaunchState } from '../../shared/launch'
import type { GameProfile } from '../../shared/schemas'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const LAUNCH_SPEC: VersionedFileSpec<LaunchFile> = {
  label: 'game-launch.json',
  version: LAUNCH_FILE_VERSION,
  schema: launchFileSchema,
  migrations: {},
  createDefault: createDefaultLaunchFile
}

/** Starts a store URL or a program. The safe-mode one only writes to the log. */
export interface Launcher {
  fake: boolean
  start(command: LaunchCommand): Promise<void>
}

export interface LaunchServiceDeps {
  filePath: string
  game: (gameId: string) => GameProfile | null
  /** The command for this game, or null when Vizor does not know how to start it; notes go to the step log. */
  resolve: (game: GameProfile, pickedExe: string | null) => Promise<{ command: LaunchCommand | null; notes: string[] }>
  /** Apply the game's start steps before it runs (the controller). */
  prepare: (gameId: string) => Promise<void>
  /** Put back what `prepare` applied; returns what could not be put back. */
  undo: (gameId: string) => Promise<string[]>
  launcher: Launcher
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  changed: () => void
  log: (line: string) => void
  safeMode: boolean
  timeoutMs?: number
}

/** Read through a function: the phase can change while a step is awaited (the game appears). */
const phaseOf = (run: LaunchRun): LaunchPhase => run.phase
const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class LaunchService {
  private readonly store: VersionedStore<LaunchFile>
  private runs: LaunchRun[] = []
  private nextId = 1
  /** Set from the click until the run exists, so two quick clicks cannot both start. */
  private claimed: string | null = null
  private timers = new Map<number, unknown>()

  constructor(private readonly d: LaunchServiceDeps) {
    this.store = VersionedStore.open(d.filePath, LAUNCH_SPEC)
  }

  state(): LaunchState {
    return { runs: structuredClone(this.runs), exePaths: { ...this.store.get().exePaths }, safeMode: this.d.safeMode, loadError: this.store.loadError }
  }

  private iso(ms = this.d.now()): string {
    return new Date(ms).toISOString()
  }

  private note(run: LaunchRun, text: string): void {
    run.log = [...run.log, { at: this.iso(), text: text.slice(0, 600) }].slice(-MAX_LAUNCH_LOG)
    this.d.log(`launch ${run.gameName}: ${text}`)
  }

  private waiting(): LaunchRun | null {
    return this.runs.find((r) => isWaiting(r.phase)) ?? null
  }

  private stopTimer(run: LaunchRun): void {
    const h = this.timers.get(run.id)
    if (h !== undefined) this.d.clearTimer(h)
    this.timers.delete(run.id)
  }

  private startingText(run: LaunchRun): string {
    return t(`launch.status.starting.${run.command.method}`, { game: run.gameName })
  }

  // ---- Play -----------------------------------------------------------------------------------------------

  async play(gameId: string): Promise<LaunchPlayResult> {
    const busy = this.waiting()
    if (busy) throw new Error(t('launch.err.busy', { game: busy.gameName }))
    if (this.claimed !== null) throw new Error(t('launch.err.busy', { game: this.d.game(this.claimed)?.name ?? this.claimed }))
    const game = this.d.game(gameId)
    if (!game) throw new Error(t('launch.err.noGame', { id: gameId }))
    this.claimed = gameId
    let run: LaunchRun
    let resolveNotes: string[]
    try {
      const { command, notes } = await this.d.resolve(game, this.store.get().exePaths[gameId] ?? null)
      if (!command) {
        this.d.log(`launch ${game.name}: no way to start it is known${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`)
        return { kind: 'unknown', state: this.state() }
      }
      run = {
        id: this.nextId++,
        gameId,
        gameName: game.name,
        phase: 'preparing',
        command,
        commandText: commandText(command),
        startedAt: this.iso(),
        prepareMs: null,
        launchedAt: null,
        appearedAfterMs: null,
        endedAt: null,
        error: null,
        problems: [],
        log: []
      }
      this.runs = [run, ...this.runs].slice(0, MAX_LAUNCH_RUNS)
      resolveNotes = notes
    } finally {
      this.claimed = null
    }
    for (const n of resolveNotes) this.note(run, n)
    this.note(run, t('launch.log.command', { command: run.commandText, source: t(`launch.source.${run.command.source}`) }))
    this.note(run, t('launch.log.preparing'))
    this.d.changed()

    const t0 = this.d.now()
    try {
      await this.d.prepare(gameId)
    } catch (err) {
      run.phase = 'failed'
      run.error = t('launch.err.prepareFailed', { error: msg(err) })
      run.endedAt = this.iso()
      this.note(run, run.error)
      this.d.changed()
      throw new Error(run.error, { cause: err })
    }
    run.prepareMs = this.d.now() - t0
    this.note(run, t('launch.log.prepared', { ms: run.prepareMs }))
    if (phaseOf(run) === 'playing') {
      // The game appeared while it was being prepared (it was started some other way): detection has it.
      this.d.changed()
      return { kind: 'started', state: this.state() }
    }

    run.phase = 'starting'
    this.note(run, this.startingText(run))
    this.d.changed()
    try {
      await this.d.launcher.start(run.command)
    } catch (err) {
      run.error = t('launch.err.startFailed', { error: msg(err) })
      this.note(run, run.error)
      // The game cannot start, so nothing prepared for it may stay.
      try {
        run.problems = await this.d.undo(gameId)
      } catch (undoErr) {
        run.problems = [msg(undoErr)]
      }
      for (const p of run.problems) this.note(run, t('launch.log.notPutBack', { problem: p }))
      this.note(run, run.problems.length === 0 ? t('launch.log.undone') : t('launch.log.undoneNotAll'))
      run.phase = 'failed'
      run.endedAt = this.iso()
      this.d.changed()
      throw new Error(run.problems.length === 0 ? run.error : `${run.error}\n${run.problems.join('\n')}`, { cause: err })
    }
    if (phaseOf(run) !== 'playing') {
      // (gameAppeared may have run while the launcher was starting)
      run.launchedAt = this.iso()
      this.note(run, this.d.launcher.fake ? t('launch.log.fakeStarted', { command: run.commandText }) : t('launch.log.started'))
      const ms = this.d.timeoutMs ?? LAUNCH_TIMEOUT_MS
      this.timers.set(run.id, this.d.setTimer(() => this.timedOut(run.id), ms))
    }
    this.d.changed()
    return { kind: 'started', state: this.state() }
  }

  private timedOut(id: number): void {
    this.timers.delete(id)
    const run = this.runs.find((r) => r.id === id)
    if (!run || run.phase !== 'starting') return
    run.phase = 'slow'
    this.note(run, t('launch.log.slow', { seconds: Math.round((this.d.timeoutMs ?? LAUNCH_TIMEOUT_MS) / 1000) }))
    this.d.changed()
  }

  // ---- detection takes over -------------------------------------------------------------------------------

  /** The prepared game appeared: detection has it now. */
  gameAppeared(gameId: string): void {
    const run = this.runs.find((r) => r.gameId === gameId && isWaiting(r.phase))
    if (!run) return
    this.stopTimer(run)
    if (run.launchedAt !== null) run.appearedAfterMs = this.d.now() - Date.parse(run.launchedAt)
    run.phase = 'playing'
    this.note(run, run.appearedAfterMs === null ? t('launch.log.appearedEarly') : t('launch.log.appeared', { ms: run.appearedAfterMs }))
    this.d.changed()
  }

  /** The game closed and the controller put everything back. */
  gameClosed(gameId: string): void {
    const run = this.runs.find((r) => r.gameId === gameId && r.phase === 'playing')
    if (!run) return
    run.phase = 'ended'
    run.endedAt = this.iso()
    this.note(run, t('launch.log.closed'))
    this.d.changed()
  }

  // ---- Undo the preparation -------------------------------------------------------------------------------

  async undo(): Promise<LaunchState> {
    const run = this.waiting()
    if (!run) throw new Error(t('launch.err.nothingWaiting'))
    if (run.phase === 'preparing') throw new Error(t('launch.err.stillPreparing', { game: run.gameName }))
    this.stopTimer(run)
    this.note(run, t('launch.log.undoing'))
    run.problems = await this.d.undo(run.gameId)
    for (const p of run.problems) this.note(run, t('launch.log.notPutBack', { problem: p }))
    run.phase = 'undone'
    run.endedAt = this.iso()
    this.note(run, run.problems.length === 0 ? t('launch.log.undone') : t('launch.log.undoneNotAll'))
    this.d.changed()
    if (run.problems.length > 0) throw new Error(t('launch.err.undoNotAll', { problems: run.problems.join('\n') }))
    return this.state()
  }

  // ---- the picked program ---------------------------------------------------------------------------------

  setExe(gameId: string, file: string): LaunchState {
    if (!this.d.game(gameId)) throw new Error(t('launch.err.noGame', { id: gameId }))
    const exe = launchExePathSchema.parse(file)
    this.store.update((f) => ({ ...f, exePaths: { ...f.exePaths, [gameId]: exe } }))
    this.d.changed()
    return this.state()
  }

  clearExe(gameId: string): LaunchState {
    this.store.update((f) => ({ ...f, exePaths: Object.fromEntries(Object.entries(f.exePaths).filter(([id]) => id !== gameId)) }))
    this.d.changed()
    return this.state()
  }

  resetBroken(): LaunchState {
    this.store.resetBroken()
    this.d.changed()
    return this.state()
  }

  /** The app is quitting: no timer may fire after this. */
  stop(): void {
    for (const h of this.timers.values()) this.d.clearTimer(h)
    this.timers.clear()
  }
}
