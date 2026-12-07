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
  type Recap,
  type RecapFile,
  type RecapSettings,
  type RecapSnapshot
} from '../../shared/recap'
import type { NetqTargetData } from '../../shared/netq'
import type { SlowdownInputs } from '../../shared/recap-slowdowns' // lagwhy
import type { SessionRecord } from '../../shared/sessions'
import type { RecapObs } from '../../shared/obs' // obs
import { fmt, t } from '../i18n'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { RecapPingTracker } from './ping-tracker'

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
  /** Show the Windows notification (the caller decides what safe mode does). */
  notify: (title: string, body: string) => void
  /**
   * lagwhy: what was recording at the end of the game (lag detective, Black Box) and the Black Box tab
   * reading, for "What slowed you down". Without it the recap has no such section.
   */
  slowdowns?: () => SlowdownInputs,
  /** obs: what OBS did during a session (clips, skipped frames); collected by the OBS service. */
  obs?: { gameStarted(gameId: string): void; take(gameId: string): RecapObs | null }
}

export class RecapService {
  private readonly store: VersionedStore<RecapFile>
  private readonly ping = new RecapPingTracker()

  constructor(private readonly d: RecapDeps) {
    this.store = VersionedStore.open(d.filePath, RECAP_SPEC)
  }

  snapshot(): RecapSnapshot {
    return recapSnapshot(this.store.get(), this.store.loadError)
  }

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
    const recap = buildRecap(rec, this.d.history(), this.ping.take(rec.gameId), this.d.slowdowns?.(), this.d.obs?.take(rec.gameId) ?? null) // lagwhy: slowdowns; obs
    this.store.update((f) => addRecap(f, recap))
    this.changed()
    if (notify && this.store.get().settings.notify) {
      const n = recapNotice(t, recap, (v) => fmt().number(v))
      this.d.notify(n.title, n.body)
    }
    return recap
  }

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
