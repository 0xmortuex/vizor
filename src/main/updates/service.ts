/**
 * Updates and "What's new" (updates.json: own file, own version, atomic writes).
 *
 * - startup(): remembers the version that runs (which decides the "What's new" card), then checks for an
 *   update when automatic checking is on.
 * - recheckIfDue(): the same look again every few hours while the app stays open, never while a game runs.
 * - check(): asks the feed; a newer version is downloaded in the background and becomes `ready`.
 * - install(): only after the person's click. The app quits through its normal cleanup and the installer is
 *   started at the very end (onQuit), so nothing the app changed is left behind by the update.
 * - Every failure is recorded (lastError, shown on the Settings card) and written to the app log.
 * - Safe mode and an unpackaged run never create the updater, so nothing is contacted or installed.
 */
import { t } from '../i18n'
import {
  classifyUpdateError,
  compareVersions,
  createDefaultUpdatesFile,
  pendingWhatsNew,
  recordStart,
  RECHECK_AFTER_MS,
  UPDATE_FEED,
  UPDATES_FILE,
  UPDATES_FILE_VERSION,
  updatesFileSchema,
  type UpdateError,
  type UpdateOffReason,
  type UpdatePhase,
  type UpdatesFile,
  type UpdatesSettingsPatch,
  type UpdatesSnapshot
} from '../../shared/updates'
import type { UpdateSigningInfo } from '../../shared/update-signing'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { UpdaterPort } from './port'

export const UPDATES_SPEC: VersionedFileSpec<UpdatesFile> = {
  label: UPDATES_FILE,
  version: UPDATES_FILE_VERSION,
  schema: updatesFileSchema,
  migrations: {},
  createDefault: createDefaultUpdatesFile
}

export interface UpdatesDeps {
  filePath: string
  currentVersion: string
  safeMode: boolean
  isPackaged: boolean
  /** data.json was there before this start (an existing install, not a first run). */
  existingInstall: boolean
  /** A download would cost a running game its ping. */
  gameRunning: () => boolean
  /** Called at most once, and never in safe mode or an unpackaged run. */
  createUpdater: () => UpdaterPort
  now: () => Date
  emit: (s: UpdatesSnapshot) => void
  /** Told once at start when the last "Restart to install" did not install this version. */
  notInstalled: (version: string) => void
  log: { info: (line: string) => void; error: (line: string) => void }
  /** Quit the app through its normal path (before-quit cleanup). */
  quit: () => void
  /** Reads whether this build is signed and the updater verifies publishers (./signing.ts). Read-only, also in safe mode. */
  readSigning: () => Promise<UpdateSigningInfo>
}

export class UpdatesService {
  private readonly store: VersionedStore<UpdatesFile>
  private port: UpdaterPort | null = null
  private phase: UpdatePhase
  private availableVersion: string | null = null
  private progress: number | null = null
  /** Kept in memory too, so a failure is shown even when updates.json cannot be written. */
  private lastError: UpdateError | null
  private lastCheckAt: string | null
  private installRequested = false
  private notInstalled: string | null = null
  private signing: UpdateSigningInfo | null = null
  private signingError: string | null = null

  constructor(private readonly d: UpdatesDeps) {
    this.store = VersionedStore.open(d.filePath, UPDATES_SPEC)
    const f = this.store.get()
    this.lastError = f.lastError
    this.lastCheckAt = f.lastCheckAt
    this.phase = this.offReason() ? 'off' : 'idle'
  }

  private offReason(): UpdateOffReason | null {
    if (this.d.safeMode) return 'safe-mode'
    if (!this.d.isPackaged) return 'not-packaged'
    return null
  }

  snapshot(): UpdatesSnapshot {
    const f = this.store.get()
    return {
      phase: this.phase,
      offReason: this.offReason(),
      currentVersion: this.d.currentVersion,
      availableVersion: this.availableVersion,
      progress: this.progress,
      autoCheck: f.autoCheck,
      channel: f.channel,
      lastCheckAt: this.lastCheckAt,
      lastError: this.lastError,
      notInstalled: this.notInstalled,
      whatsNew: pendingWhatsNew(f),
      loadError: this.store.loadError,
      feed: `github.com/${UPDATE_FEED.owner}/${UPDATE_FEED.repo}`,
      signing: this.signing,
      signingError: this.signingError
    }
  }

  private changed(): void {
    this.d.emit(this.snapshot())
  }

  /**
   * Write a change unless updates.json is unreadable. That case is not hidden: the card shows loadError with
   * "Keep a copy and start fresh", and the in-memory state still shows the result.
   */
  private persist(change: (f: UpdatesFile) => UpdatesFile): void {
    if (this.store.loadError) {
      this.d.log.error(`updates: ${UPDATES_FILE} is not written while it cannot be read (${this.store.loadError})`)
      return
    }
    this.store.update(change)
  }

  /** At app start: remember the running version, then check when automatic checking is on. */
  startup(): void {
    const pending = this.store.get().pendingInstall
    this.persist(({ pendingInstall: _done, ...f }) => recordStart(f, this.d.currentVersion, this.d.existingInstall))
    if (pending !== undefined && compareVersions(this.d.currentVersion, pending) < 0) {
      this.notInstalled = pending
      this.d.log.error(`updates: Vizor closed to install ${pending}, but ${this.d.currentVersion} still runs`)
      this.d.notInstalled(pending)
    }
    const whatsNew = pendingWhatsNew(this.store.get())
    if (whatsNew) this.d.log.info(`updates: showing the notes of ${whatsNew} on the Dashboard`)
    void this.readSigning()
    const off = this.offReason()
    if (off) {
      this.d.log.info(`updates: off (${off}); nothing is contacted`)
      return
    }
    if (this.store.get().autoCheck) void this.check()
  }

  /** On a timer: look again when the last look is old enough or failed. */
  recheckIfDue(): void {
    if (this.offReason() || !this.store.get().autoCheck || this.d.gameRunning()) return
    const recent = this.lastCheckAt !== null && this.d.now().getTime() - Date.parse(this.lastCheckAt) < RECHECK_AFTER_MS
    if (recent && this.phase !== 'error') return
    void this.check()
  }

  /** Once per run, in the background (the signature check runs PowerShell). */
  private async readSigning(): Promise<void> {
    try {
      const info = await this.d.readSigning()
      this.signing = info
      const b = info.build
      this.d.log.info(
        `updates: this build is ${b.state}${b.subject ? ` (${b.subject})` : ''}${b.error ? ` (signature check failed: ${b.error})` : ''}; ` +
          `publisher verification: ${info.verification}${info.publisherNames.length > 0 ? ` (requires ${info.publisherNames.join(' | ')})` : ''}`
      )
      if (info.configError) this.d.log.error(`updates: app-update.yml could not be read: ${info.configError}`)
      if (info.verification === 'mismatch') this.d.log.error('updates: app-update.yml requires a publisher this build is not signed by; updates signed like this build will be refused')
    } catch (err) {
      this.signingError = (err as Error).message
      this.d.log.error(`updates: could not read the signing state: ${this.signingError}`)
    }
    this.changed()
  }

  private updater(): UpdaterPort {
    const off = this.offReason()
    if (off === 'safe-mode') throw new Error(t('updates.error.safeMode'))
    if (off === 'not-packaged') throw new Error(t('updates.error.notPackaged'))
    if (!this.port) this.port = this.d.createUpdater()
    this.port.setAllowPrerelease(this.store.get().channel === 'beta')
    return this.port
  }

  /**
   * Ask the feed. Resolves after the check itself; a found update downloads in the background. A failure
   * does not reject: it is recorded, logged and shown on the card (the returned snapshot carries it).
   */
  async check(): Promise<UpdatesSnapshot> {
    const port = this.updater()
    if (this.phase === 'checking' || this.phase === 'downloading' || this.phase === 'ready') return this.snapshot()
    this.phase = 'checking'
    this.changed()
    const channel = this.store.get().channel
    try {
      const r = await port.check()
      if (this.store.get().channel !== channel) return await this.recheck()
      this.lastCheckAt = this.d.now().toISOString()
      this.lastError = null
      this.persist((f) => ({ ...f, lastCheckAt: this.lastCheckAt, lastError: null }))
      if (!r.available) {
        this.phase = 'current'
        this.availableVersion = null
        this.d.log.info(`updates: ${this.d.currentVersion} is current (feed: ${r.version})`)
        this.changed()
        return this.snapshot()
      }
      this.availableVersion = r.version
      this.phase = 'downloading'
      this.progress = 0
      this.d.log.info(`updates: ${r.version} found; downloading`)
      this.changed()
      void this.download(port, r.version)
    } catch (err) {
      if (this.store.get().channel !== channel) return this.leftChannel(err, 'check')
      this.fail(err, 'check')
    }
    return this.snapshot()
  }

  /** The channel was switched: what the other channel offered is dropped and the new one is asked. */
  private recheck(): Promise<UpdatesSnapshot> {
    this.phase = 'idle'
    this.availableVersion = null
    this.progress = null
    return this.check()
  }

  /** A failure on the channel that was left says nothing about the new one: it is only logged. */
  private leftChannel(err: unknown, during: 'check' | 'download'): Promise<UpdatesSnapshot> {
    this.d.log.error(`updates: the ${during} on the channel before the switch failed: ${err instanceof Error ? err.message : String(err)}`)
    return this.recheck()
  }

  private async download(port: UpdaterPort, version: string): Promise<void> {
    const channel = this.store.get().channel
    try {
      await port.download((percent) => {
        const p = Math.max(0, Math.min(100, Math.floor(percent)))
        if (p === this.progress) return
        this.progress = p
        this.changed()
      })
      if (this.store.get().channel !== channel) return void (await this.recheck())
      this.phase = 'ready'
      this.progress = null
      this.d.log.info(`updates: ${version} downloaded and verified; waiting for "Restart to install"`)
      this.changed()
    } catch (err) {
      if (this.store.get().channel !== channel) return void (await this.leftChannel(err, 'download'))
      this.fail(err, 'download')
    }
  }

  private fail(err: unknown, during: 'check' | 'download' | 'install'): void {
    const e = (typeof err === 'object' && err !== null ? err : { message: String(err) }) as { message?: unknown; code?: unknown; statusCode?: unknown }
    const message = typeof e.message === 'string' ? e.message : String(err)
    const kind = during === 'install' ? 'install' : classifyUpdateError(e)
    const at = this.d.now().toISOString()
    this.lastError = { at, kind, message: message.slice(0, 2000), code: typeof e.code === 'string' ? e.code.slice(0, 80) : null }
    if (during === 'check') this.lastCheckAt = at
    this.phase = 'error'
    this.progress = null
    this.d.log.error(`updates: the ${during} failed (${kind}): ${message}`)
    try {
      this.persist((f) => ({ ...f, lastError: this.lastError, lastCheckAt: this.lastCheckAt }))
    } catch (writeErr) {
      this.d.log.error(`updates: could not write ${UPDATES_FILE}: ${(writeErr as Error).message}`)
    }
    this.changed()
  }

  /** "Restart to install": quit through the normal path; the installer starts in onQuit(). */
  install(): void {
    if (this.phase !== 'ready' || !this.port) throw new Error(t('updates.error.notReady'))
    const version = this.availableVersion
    if (version !== null) {
      try {
        this.persist((f) => ({ ...f, pendingInstall: version }))
      } catch (err) {
        // Only the "was not installed" message at the next start depends on it.
        this.d.log.error(`updates: could not write ${UPDATES_FILE}: ${(err as Error).message}`)
      }
    }
    this.installRequested = true
    this.d.log.info(`updates: install of ${this.availableVersion ?? '?'} requested; quitting`)
    this.d.quit()
  }

  /** From app 'quit' (after the before-quit cleanup). Starts the installer only when the person asked for it. */
  onQuit(): void {
    if (!this.installRequested || !this.port) return
    const started = this.port.install()
    if (!started) this.fail(new Error(t('updates.error.installNotStarted')), 'install')
  }

  settings(patch: UpdatesSettingsPatch): UpdatesSnapshot {
    const before = this.store.get().channel
    this.store.update((f) => ({ ...f, ...patch }))
    if (patch.channel !== undefined && patch.channel !== before && this.port) {
      this.port.setAllowPrerelease(patch.channel === 'beta')
      // A running check or download notices the switch when it ends.
      if (this.phase !== 'checking' && this.phase !== 'downloading') void this.recheck()
    }
    this.changed()
    return this.snapshot()
  }

  dismissWhatsNew(): UpdatesSnapshot {
    this.store.update((f) => (f.whatsNew ? { ...f, whatsNew: { ...f.whatsNew, dismissed: true } } : f))
    this.changed()
    return this.snapshot()
  }

  resetBroken(): UpdatesSnapshot {
    const aside = this.store.resetBroken()
    this.d.log.info(`updates: ${UPDATES_FILE} could not be read; it was kept as ${aside}`)
    this.store.update((f) => recordStart(f, this.d.currentVersion, this.d.existingInstall))
    this.changed()
    return this.snapshot()
  }
}
