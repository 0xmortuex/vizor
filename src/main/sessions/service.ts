/**
 * Play-session history. Wraps the tracker and sessions.json (own file, own version, atomic writes)
 * and answers the sessions:* IPC channels. The controller reports what happens to a game; this
 * class decides nothing about the games themselves.
 *
 * Nothing here talks to a network. The only way history leaves the file is the CSV export, which
 * writes where the user chose.
 */
import fs from 'node:fs'
import { t } from '../i18n'
import path from 'node:path'
import {
  createDefaultSessionsFile,
  MAX_SESSIONS,
  SESSIONS_FILE_VERSION,
  sessionsFileSchema,
  type ActiveSession,
  type Applied,
  type SessionRecord,
  type SessionContext, // regress
  type SessionSummary,
  type SessionsFile,
  type SessionsSnapshot
} from '../../shared/sessions'
import { sessionsToCsv } from '../../shared/sessions-logic'
import { defaultLagSettings, MAX_INCIDENTS_TOTAL, type LagIncident, type LagSettings } from '../../shared/lag' // lag
import { boundIncidentTotal } from '../../shared/lag-engine' // lag
import type { VramNote } from '../../shared/vram' // vram
import type { LeakNote } from '../../shared/leak' // leak
import type { ClipsNote } from '../../shared/clips' // clips
import type { PadDropNote } from '../../shared/paddrop' // paddrop
import type { GameProfile } from '../../shared/schemas'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { recoverSessions, SessionTracker } from './tracker'
import { isEmptyContext } from './context' // regress
import { firstOnDriver, newDriverFor, type CrashInfo } from '../../shared/crash' // crash
import type { StartFailInfo } from '../../shared/startfail' // startfail

/** Upgrade steps from older sessions.json versions. */
export const SESSIONS_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  /** 1 -> 2: finished sessions gain a frame summary; the old ones have none. */
  1: (raw) => {
    const f = raw as { sessions?: unknown }
    if (!Array.isArray(f.sessions)) return raw
    return { ...(raw as object), version: 2, sessions: f.sessions.map((s: unknown) => ({ ...(s as object), summary: null })) }
  },
  // bottleneck: begin
  /** 2 -> 3: a frame summary may carry a bottleneck verdict; the old ones have none. */
  2: (raw) => {
    const f = raw as { sessions?: unknown }
    if (!Array.isArray(f.sessions)) return raw
    return {
      ...(raw as object),
      version: 3,
      sessions: f.sessions.map((s: unknown) => {
        const rec = s as { summary?: unknown }
        return rec.summary && typeof rec.summary === 'object' ? { ...rec, summary: { ...(rec.summary as object), bottleneck: null } } : rec
      })
    }
  },
  // bottleneck: end
  // lag: begin
  /** 3 -> 4: the lag detective's switches (on, Normal). Finished sessions keep working: their incidents are optional. */
  3: (raw) => {
    if (typeof raw !== 'object' || raw === null) return raw
    return { ...(raw as object), version: 4, lag: defaultLagSettings() }
  },
  // lag: end
  // throttle: begin
  /** 4 -> 5: a frame summary may carry a throttle summary; the old ones have none. */
  4: (raw) => {
    const f = raw as { sessions?: unknown }
    if (!Array.isArray(f.sessions)) return raw
    return {
      ...(raw as object),
      version: 5,
      sessions: f.sessions.map((s: unknown) => {
        const rec = s as { summary?: unknown }
        return rec.summary && typeof rec.summary === 'object' ? { ...rec, summary: { ...(rec.summary as object), throttle: null } } : rec
      })
    }
  },
  // throttle: end
  /** 5 -> 6 (crash): a finished session may carry the crash Windows recorded; the old ones have none. */
  5: (raw) => (typeof raw === 'object' && raw !== null ? { ...(raw as object), version: 6 } : raw)
}

export const SESSIONS_SPEC: VersionedFileSpec<SessionsFile> = {
  label: 'sessions.json',
  version: SESSIONS_FILE_VERSION,
  schema: sessionsFileSchema,
  migrations: SESSIONS_MIGRATIONS,
  createDefault: createDefaultSessionsFile
}

export interface SessionsDeps {
  filePath: string
  safeMode: boolean
  now: () => number
  newId: () => string
  /** Tell the page the history changed. */
  emit: (snapshot: SessionsSnapshot) => void
  /** Ask where to save (null = cancelled). Raises in safe mode unless the probe hook is set. */
  chooseExportPath: (defaultName: string) => Promise<string | null>
  /** lag: the incidents of a game's run, handed over when its session ends (the recorder forgets them). */
  incidentsFor?: (gameId: string) => LagIncident[]
  /** vram: whether graphics memory was full during a game's run, handed over when its session ends (the watcher forgets the run). */
  vramFor?: (gameId: string) => VramNote | null
  /** leak: whether the game's memory climbed steadily during its run, handed over when its session ends (the watcher forgets it). */
  leakFor?: (gameId: string) => LeakNote | null
  /** clips: whether Discord's Clips recorder ran busy during the game's run, handed over when its session ends (the watcher forgets it). */
  clipsFor?: (gameId: string) => ClipsNote | null
  /** paddrop: the controllers that dropped out and came back during the game's run, handed over when its session ends (the watcher forgets it). */
  padDropsFor?: (gameId: string) => PadDropNote | null
  // regress: begin
  /** One read of the PC's facts when a game starts (driver, Windows build, game file, power plan, refresh rate). */
  readContext?: (game: GameProfile) => Promise<SessionContext>
  /** A failure of that read: raised to the owner, never swallowed. */
  reportProblem?: (message: string) => void
  // regress: end
  // crash: begin
  /** Windows' crash record of a game that just exited (read only), or null: no record = it did not crash. */
  findCrash?: (rec: SessionRecord) => Promise<CrashInfo | null>
  /** A crash was kept on this session. `firstSinceDriver`: its first crash since the graphics driver changed to this version. */
  onCrash?: (rec: SessionRecord, firstSinceDriver: string | null) => void,
  // crash: end
  /** gameupdate: the crash check of a session that exited found no crash (also when there is no crash finder). */
  onNoCrash?: (rec: SessionRecord) => void
  // startfail: begin
  /** The running game's program path, read once at its start (the program may be gone when its session ends). */
  exePathAtStart?: (game: GameProfile) => Promise<string | null>
  /** Whether a game that just exited could not start for want of DLLs (read only), or null. */
  findStartFail?: (rec: SessionRecord, exePath: string | null) => Promise<StartFailInfo | null>
  /** A start failure was kept on this session. */
  onStartFail?: (rec: SessionRecord) => void
  // startfail: end
  /** warmup: a game started; true when its session is a warm-up (first after a shader clean or driver change). */
  warmupStart?: (game: GameProfile) => boolean
}

/** How often the heartbeat is written while a game runs: what a crash can lose is at most this. */
export const HEARTBEAT_MS = 60_000

export class SessionsService {
  private readonly store: VersionedStore<SessionsFile>
  private readonly tracker: SessionTracker
  /** regress: what was read at each running game's start, until its session ends. */
  private readonly contexts = new Map<string, SessionContext>()
  /** warmup: the running games whose session is a warm-up. */
  private readonly warmups = new Set<string>()
  /** startfail: each running game's program path, as read at its start. */
  private readonly startPaths = new Map<string, Promise<string | null>>()

  constructor(private readonly d: SessionsDeps) {
    this.store = VersionedStore.open(d.filePath, SESSIONS_SPEC)
    this.tracker = new SessionTracker({ now: d.now, newId: d.newId })
  }

  get loadError(): string | null {
    return this.store.loadError
  }

  snapshot(): SessionsSnapshot {
    const file = this.store.get()
    return {
      sessions: [...file.sessions].reverse(),
      active: this.tracker.list(),
      loadError: this.store.loadError,
      max: MAX_SESSIONS,
      safeMode: this.d.safeMode,
      lag: file.lag // lag
    }
  }

  private persist(finished: readonly SessionRecord[] = []): void {
    this.store.update((f) => ({ ...f, sessions: boundIncidentTotal([...f.sessions, ...finished].slice(-MAX_SESSIONS), MAX_INCIDENTS_TOTAL), active: this.tracker.list() }))
    this.d.emit(this.snapshot())
  }

  /**
   * Startup: close what a crash left behind, "recovered at next start". `notes` say what the
   * start itself put back; `problems` are errors from that.
   */
  recoverOnStartup(notes: readonly string[], problems: readonly string[]): SessionRecord[] {
    const leftover: ActiveSession[] = this.store.get().active
    if (leftover.length === 0) return []
    const closed = recoverSessions(leftover, notes, problems)
    this.tracker.load([])
    this.persist(closed)
    return closed
  }

  /** A configured game started. `applied` is what is on right now. */
  gameStarted(game: GameProfile, applied: Applied): void {
    if (!this.tracker.start({ gameId: game.id, gameName: game.name, exe: game.exe }, applied)) return
    this.persist()
    // startfail: the path is read now, while the program still runs; a failure is raised and the check skipped
    const readPath = this.d.exePathAtStart
    if (readPath) {
      this.startPaths.set(
        game.id,
        readPath(game).catch((err: unknown) => {
          this.d.reportProblem?.(t('sessions.startfail.failed', { detail: err instanceof Error ? err.message : String(err) }))
          return null
        })
      )
    }
    // warmup: asked once at the start; a failure is raised to the owner and the session is not marked
    if (this.d.warmupStart) {
      try {
        if (this.d.warmupStart(game)) this.warmups.add(game.id)
      } catch (err) {
        this.d.reportProblem?.(t('sessions.warmup.err', { error: err instanceof Error ? err.message : String(err) }))
      }
    }
    // regress: begin (one read at the start; the session keeps the result when it ends)
    const read = this.d.readContext
    if (read) {
      const startedId = this.tracker.list().find((s) => s.gameId === game.id)?.id
      void read(game)
        .then((ctx) => {
          const still = this.tracker.list().find((s) => s.gameId === game.id)
          if (still && still.id === startedId && !isEmptyContext(ctx)) this.contexts.set(game.id, ctx)
        })
        .catch((err: unknown) => this.d.reportProblem?.(t('sessions.ctx.failed', { detail: err instanceof Error ? err.message : String(err) })))
    }
    // regress: end
  }

  /** What is on changed while the game runs (bypass or boost started later, a hotkey ...). */
  gameApplied(game: GameProfile, applied: Applied): void {
    if (this.tracker.noteApplied(game.id, applied)) this.persist()
  }

  gameExited(game: GameProfile, applied: Applied, problems: readonly string[], summary: SessionSummary | null = null, notes: readonly string[] = []): void {
    this.tracker.noteApplied(game.id, applied)
    const rec = this.tracker.end(game.id, 'game-exited', problems, undefined, notes, summary, this.takeIncidents(game.id)) // acgate: notes (the gate's lines); lag: incidents
    if (!rec) return
    const done = this.withContext(rec) // regress
    this.persist([done])
    this.lookForCrash(done) // crash
    this.lookForStartFail(done) // startfail
  }

  // startfail: begin
  /** After the session is saved: a game that closed right after starting is checked for missing DLLs, kept on the session. */
  private lookForStartFail(rec: SessionRecord): void {
    const exePath = this.startPaths.get(rec.gameId) ?? Promise.resolve(null)
    this.startPaths.delete(rec.gameId)
    const find = this.d.findStartFail
    if (!find) return
    void exePath
      .then((p) => find(rec, p))
      .then((startFail) => {
        if (!startFail) return
        const s = this.store.get().sessions.find((x) => x.id === rec.id)
        if (!s) return // the history was cleared meanwhile
        this.store.update((f) => ({ ...f, sessions: f.sessions.map((x) => (x.id === rec.id ? { ...x, startFail } : x)) }))
        this.d.emit(this.snapshot())
        this.d.onStartFail?.({ ...s, startFail })
      })
      .catch((err: unknown) => this.d.reportProblem?.(t('sessions.startfail.failed', { detail: err instanceof Error ? err.message : String(err) })))
  }
  // startfail: end

  // crash: begin
  /** After the session is saved: ask Windows whether the game crashed, and keep what failed on the session. */
  private lookForCrash(rec: SessionRecord): void {
    const find = this.d.findCrash
    if (!find) {
      this.d.onNoCrash?.(rec) // gameupdate
      return
    }
    void find(rec)
      .then((found) => {
        if (!found) {
          if (this.store.get().sessions.some((s) => s.id === rec.id)) this.d.onNoCrash?.(rec) // gameupdate: unless the history was cleared meanwhile
          return
        }
        const list = this.store.get().sessions
        const at = list.findIndex((s) => s.id === rec.id)
        if (at < 0) return // the history was cleared meanwhile
        const earlier = list.slice(0, at)
        const newDriver = newDriverFor(earlier, list[at]?.context?.gpuDriver)
        const crash: CrashInfo = newDriver ? { ...found, newDriver } : found
        this.store.update((f) => ({ ...f, sessions: f.sessions.map((s) => (s.id === rec.id ? { ...s, crash } : s)) }))
        this.d.emit(this.snapshot())
        this.d.onCrash?.({ ...(list[at] as SessionRecord), crash }, newDriver && firstOnDriver(earlier, newDriver) ? newDriver : null)
      })
      .catch((err: unknown) => this.d.reportProblem?.(t('sessions.crash.failed', { detail: err instanceof Error ? err.message : String(err) })))
  }
  // crash: end

  /** The app is quitting: every running game's session ends here, after everything was restored. */
  shutdown(problems: readonly string[], summaryFor?: (exe: string) => SessionSummary | null): void {
    const closed = this.tracker.endAll('app-quit', problems, summaryFor, (gameId) => this.takeIncidents(gameId))
    this.startPaths.clear() // startfail: an app quit is never a start failure
    if (closed.length > 0) this.persist(closed.map((r) => this.withContext(r))) // regress
  }

  // regress: begin
  /** The record with what was read at its start (when anything was), and its warm-up mark (warmup). */
  private withContext(rec: SessionRecord): SessionRecord {
    const ctx = this.contexts.get(rec.gameId)
    this.contexts.delete(rec.gameId)
    const vram = this.d.vramFor?.(rec.gameId) ?? null // vram
    const leak = this.d.leakFor?.(rec.gameId) ?? null // leak
    const clips = this.d.clipsFor?.(rec.gameId) ?? null // clips
    const padDrops = this.d.padDropsFor?.(rec.gameId) ?? null // paddrop
    const warm = this.warmups.delete(rec.gameId) // warmup
    return { ...rec, ...(ctx ? { context: ctx } : {}), ...(vram ? { vram } : {}), ...(leak ? { leak } : {}), ...(clips ? { clips } : {}), ...(padDrops ? { padDrops } : {}), ...(warm ? { warmup: true as const } : {}) }
  }
  // regress: end

  // blackbox: begin (read-only lookups the Black Box adapter uses; the history decides nothing differently)
  activeSessions(): { id: string; gameId: string; gameName: string; exe: string }[] {
    return this.tracker.list().map((s) => ({ id: s.id, gameId: s.gameId, gameName: s.gameName, exe: s.exe }))
  }

  finished(id: string): SessionRecord | undefined {
    const list = this.store.get().sessions
    for (let i = list.length - 1; i >= 0; i--) if ((list[i] as SessionRecord).id === id) return list[i]
    return undefined
  }
  // blackbox: end

  /** Called about once a minute: writes the heartbeat while a game runs. */
  tick(): void {
    if (this.tracker.heartbeat()) this.persist()
  }

  // lag: begin
  /** What the lag detective explained for this game's run. A failure is raised, never turned into 'no incidents'. */
  private takeIncidents(gameId: string): LagIncident[] {
    return this.d.incidentsFor?.(gameId) ?? []
  }

  lagSettings(): LagSettings {
    return this.store.get().lag
  }

  setLagSettings(next: LagSettings): SessionsSnapshot {
    this.store.update((f) => ({ ...f, lag: next }))
    this.d.emit(this.snapshot())
    return this.snapshot()
  }

  /** Remove every stored incident (the sessions themselves stay). Resolves to how many were removed. */
  clearIncidents(): { snapshot: SessionsSnapshot; removed: number } {
    let removed = 0
    this.store.update((f) => ({
      ...f,
      sessions: f.sessions.map((s) => {
        if (!s.incidents || s.incidents.length === 0) return s
        removed += s.incidents.length
        const { incidents: _gone, ...rest } = s
        void _gone
        return rest
      })
    }))
    this.d.emit(this.snapshot())
    return { snapshot: this.snapshot(), removed }
  }
  // lag: end

  clear(): SessionsSnapshot {
    this.store.update((f) => ({ ...f, sessions: [] }))
    this.d.emit(this.snapshot())
    return this.snapshot()
  }

  resetBroken(): SessionsSnapshot {
    this.store.resetBroken()
    this.d.emit(this.snapshot())
    return this.snapshot()
  }

  /** Write the history (oldest first) as CSV where the user chose. Resolves to the path, or null when cancelled. */
  async exportCsv(): Promise<string | null> {
    const file = this.store.get()
    const target = await this.d.chooseExportPath('game-sessions.csv')
    if (target === null) return null
    const tmp = `${target}.${process.pid}.tmp`
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(tmp, sessionsToCsv(file.sessions), 'utf8')
    fs.renameSync(tmp, target)
    return target
  }
}
