/**
 * Game recap: after a game's session ends, build its recap (src/shared/recap.ts), keep it in recap.json
 * (own file, own version, atomic writes) and, when the switch is on, show a small Windows notification.
 * The session history decides nothing differently because of this; a recap that cannot be built or saved
 * is reported, never hidden.
 */
import {
  RECAP_FILE,
  RECAP_FILE_VERSION,
  addRecap,
  buildRecap,
  createDefaultRecapFile,
  dismissRecap,
  recapFileSchema,
  recapNotice,
  recapSnapshot,
  weeklyNotice, // weekly
  type Recap,
  type RecapPing, // recapsafe
  type RecapFile,
  type RecapSettings,
  type RecapSnapshot
} from '../../shared/recap'
import type { NetqTargetData } from '../../shared/netq'
import { buildSlowdowns, slowdownsFailure, type RecapSlowdowns, type SlowdownInputs, type SlowdownsFailure } from '../../shared/recap-slowdowns' // lagwhy; recapsafe
import type { SessionRecord } from '../../shared/sessions'
import type { RecapObs } from '../../shared/obs' // obs
import { fmt, t } from '../i18n'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { RecapPingTracker } from './ping-tracker'
import { buildBoundRecap, type BoundRunData, type RecapBound } from '../../shared/bound-recap' // bound
import { buildMonthlyRecap, buildWeeklyRecap, lastWeekKey, type MonthlyRecap, type WeeklyRecap } from '../../shared/weekly-recap' // weekly; month

/** Upgrade steps from older recap.json versions (none yet). */
export const RECAP_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

export const RECAP_SPEC: VersionedFileSpec<RecapFile> = {
  label: RECAP_FILE,
  version: RECAP_FILE_VERSION,
  schema: recapFileSchema,
  migrations: RECAP_MIGRATIONS,
  createDefault: createDefaultRecapFile
}

export interface RecapDeps {
  filePath: string
  now: () => number
  /** The whole finished history (any order), for the boost comparison. */
  history: () => SessionRecord[]
  /** Tell the Dashboard. */
  emit: (snapshot: RecapSnapshot) => void
  /** Show the Windows notification (the caller decides what safe mode does). `about`: weekly = last week's recap. */
  notify: (title: string, body: string, about: 'recap' | 'weekly') => void
  /** weekly: when Vizor re-applied a tweak Windows undid (ISO times, from drift.json). */
  fixedAt: () => readonly string[]
  /**
   * lagwhy: what was recording at the end of the game (lag detective, Black Box) and the Black Box tab
   * reading, for "What slowed you down". Without it the recap has no such section.
   */
  slowdowns?: () => SlowdownInputs,
  /** recapsafe: write a line to the app log (used when what was recorded could not be read). */
  log: (line: string) => void,
  /** obs: what OBS did during a session (clips, skipped frames); collected by the OBS service. */
  obs?: { gameStarted(gameId: string): void; take(gameId: string): RecapObs | null },
  /** bound: the finished run's CPU/GPU states and stutter counts (recap/bound-collector.ts), by the game's exe. */
  bound?: { take(exe: string): BoundRunData | null },
}

export class RecapService {
  private readonly store: VersionedStore<RecapFile>
  private readonly ping = new RecapPingTracker()

  constructor(private readonly d: RecapDeps) {
    this.store = VersionedStore.open(d.filePath, RECAP_SPEC)
  }

  snapshot(): RecapSnapshot {
    return recapSnapshot(this.store.get(), this.store.loadError, this.weekly(), this.monthly()) // month: monthly
  }

  // weekly: begin
  private weekly(): WeeklyRecap | null {
    const recaps = Object.values(this.store.get().games).flat()
    return buildWeeklyRecap(this.d.now(), this.d.history(), recaps, this.d.fixedAt())
  }

  /** month: this month so far, against the month before. */
  private monthly(): MonthlyRecap | null {
    const recaps = Object.values(this.store.get().games).flat()
    return buildMonthlyRecap(this.d.now(), this.d.history(), recaps, this.d.fixedAt())
  }

  /**
   * Tell once that last week's recap is ready. Waits while a game runs (the caller asks again on every status
   * change and every hour). Nothing when nothing was played last week or "Got it" already hid it.
   */
  weeklyCheck(playing: boolean): void {
    if (playing) return
    const key = lastWeekKey(this.d.now())
    const state = this.store.get().weekly
    if (state?.notified === key || state?.seen === key) return
    const w = this.weekly()
    if (w === null) return
    this.store.update((f) => ({ ...f, weekly: { notified: key, seen: f.weekly?.seen ?? null } }))
    const n = weeklyNotice(t, w)
    this.d.notify(n.title, n.body, 'weekly')
  }

  /** "Got it": hide last week's recap from the Dashboard until next Monday (it stays in Sessions). */
  weeklySeen(): RecapSnapshot {
    const w = this.weekly()
    if (w === null) throw new Error(t('recap.week.err.none'))
    this.store.update((f) => ({ ...f, weekly: { notified: f.weekly?.notified ?? null, seen: w.week } }))
    return this.changed()
  }
  // weekly: end

  private changed(): RecapSnapshot {
    const s = this.snapshot()
    this.d.emit(s)
    return s
  }

  /** A game's session started: its ping samples are collected from now on. */
  gameStarted(gameId: string): void {
    this.ping.start(gameId, this.d.now())
    this.d.obs?.gameStarted(gameId) // obs
  }

  /** The network quality monitor took a round of samples. */
  observePing(targets: readonly NetqTargetData[]): void {
    this.ping.observe(targets)
  }

  /** A session ended without a record (nothing was running for it): forget its samples. */
  forget(gameId: string): void {
    this.ping.take(gameId)
    this.d.obs?.take(gameId) // obs
  }

  /**
   * A session was recorded: build and keep its recap. `notify` is false when the app is quitting.
   * Raises when recap.json cannot be written (the caller reports it).
   */
  sessionFinished(rec: SessionRecord, notify: boolean): Recap {
    const ping = this.ping.take(rec.gameId) // recapsafe
    const recap: Recap = { ...buildRecap(rec, this.d.history(), ping, undefined, this.d.obs?.take(rec.gameId) ?? null), ...this.slowdownsOf(rec, ping), ...this.boundOf(rec) } // lagwhy: slowdowns; obs; recapsafe; bound
    this.store.update((f) => addRecap(f, recap))
    this.changed()
    if (notify && this.store.get().settings.notify) {
      const n = recapNotice(t, recap, (v) => fmt().number(v))
      this.d.notify(n.title, n.body, 'recap')
    }
    return recap
  }

  // recapsafe: begin
  /**
   * "What slowed you down", or why it is missing. When reading what was recorded (lag detective, Black Box)
   * fails, the recap is still kept: the failure is stored in it (shown on the card, after a restart too) and logged.
   */
  private slowdownsOf(rec: SessionRecord, ping: RecapPing | null): { slowdowns?: RecapSlowdowns; slowdownsError?: SlowdownsFailure } {
    const read = this.d.slowdowns
    if (!read) return {}
    try {
      return { slowdowns: buildSlowdowns(rec, ping, read()) }
    } catch (err) {
      const failure = slowdownsFailure('read-failed', err)
      this.d.log(t('recap.slow.failedLog', { game: rec.gameName, reason: failure.reason }))
      return { slowdownsError: failure }
    }
  }
  // recapsafe: end

  // bound: begin
  /**
   * What limited the FPS and the stutter score, compared with this game's earlier recaps. Absent without the collector.
   * warmup: a warm-up session is not compared, and is never part of another session's comparison.
   */
  private boundOf(rec: SessionRecord): { bound?: RecapBound } {
    if (!this.d.bound) return {}
    const warm = new Set(this.d.history().filter((s) => s.warmup).map((s) => s.id))
    const previous = rec.warmup ? [] : (this.store.get().games[rec.gameId] ?? []).filter((r) => r.sessionId !== rec.id && !warm.has(r.sessionId)).map((r) => r.bound)
    return { bound: buildBoundRecap(this.d.bound.take(rec.exe), rec.summary, previous) }
  }
  // bound: end

  dismiss(gameId: string, sessionId: string): RecapSnapshot {
    const next = dismissRecap(this.store.get(), gameId, sessionId)
    if (next === null) throw new Error(t('recap.err.noRecap'))
    this.store.update(() => next)
    return this.changed()
  }

  setSettings(settings: RecapSettings): RecapSnapshot {
    this.store.update((f) => ({ ...f, settings }))
    return this.changed()
  }

  resetBroken(): RecapSnapshot {
    this.store.resetBroken()
    return this.changed()
  }
}
