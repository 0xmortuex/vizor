/**
 * dashwarn: starts the bypass while Roblox or Discord runs (one switch, one profile) and stops it again after
 * the grace period once both have closed. Fed by the controller's process watcher (no poller of its own).
 * Only a bypass this service started is ever stopped. The rules are in src/shared/bypass-auto.ts.
 *
 * Everything with a side effect is injected: the bypass control, the program paths, the notifications.
 * Safe mode passes a control that only logs, so nothing is started or stopped on the PC.
 */
import {
  applyBypassAutoPatch,
  BYPASS_AUTO_DEFAULT_PROFILE,
  BYPASS_AUTO_FILE_VERSION,
  BYPASS_AUTO_GRACE_MS,
  BYPASS_AUTO_LABEL,
  BYPASS_AUTO_START_DELAY_MS,
  BYPASS_AUTO_TARGETS,
  bypassAutoFileSchema,
  createDefaultBypassAutoFile,
  matchTarget,
  migrateBypassAutoV1,
  needsPath,
  nextAction,
  ourTarget,
  type BypassAutoFile,
  type BypassAutoPatch,
  type BypassAutoState,
  type BypassAutoTarget,
  type BypassAutoWait
} from '../../shared/bypass-auto'
import type { BypassStatus, HelperState, ProcessInfo } from '../../shared/types'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const BYPASS_AUTO_SPEC: VersionedFileSpec<BypassAutoFile> = {
  label: 'bypass-auto.json',
  version: BYPASS_AUTO_FILE_VERSION,
  schema: bypassAutoFileSchema,
  migrations: { 1: migrateBypassAutoV1 },
  createDefault: createDefaultBypassAutoFile
}

/** What the service needs from the bypass (BypassManager in the app, a fake in tests and safe mode). */
export interface BypassControl {
  status: () => Pick<BypassStatus, 'state' | 'autoStartedFor'>
  start: (profileId: string, startedFor: string) => Promise<void>
  stop: () => Promise<void>
}

export interface BypassAutoDeps {
  filePath: string
  safeMode: boolean
  bypass: BypassControl
  /** The stored bypass profile ids. */
  profileIds: () => string[]
  helperState: () => HelperState
  /** Program paths by PID (only read for the Microsoft Store Roblox). Null = could not be read. */
  processPaths: (pids: readonly number[]) => Promise<Map<number, string | null>>
  /** winws.exe is in the Zapret folder from Settings. */
  zapretReady: () => boolean
  /** The start-at-sign-in task ('blocked' = registered but refused by the helper, null = could not be read). */
  atSignIn: () => Promise<BypassAutoState['atSignIn']>
  notify: (kind: 'started' | 'stopped' | 'failed', title: string, body: string) => void
  log: (line: string) => void
  changed?: (s: BypassAutoState) => void
  now?: () => number
  graceMs?: number
  startDelayMs?: number
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class BypassAutoService {
  private readonly store: VersionedStore<BypassAutoFile>
  private running = new Set<BypassAutoTarget>()
  private readonly since = new Map<BypassAutoTarget, number>()
  /** A start was tried while Roblox or Discord stayed open (reset once both closed). */
  private tried = false
  private goneSince: number | null = null
  /** PID -> path for the Store names, so a path is read once per process. */
  private readonly pathCache = new Map<number, string | null>()
  private busy = false
  private signIn: BypassAutoState['atSignIn'] = null

  constructor(private readonly d: BypassAutoDeps) {
    this.store = VersionedStore.open(d.filePath, BYPASS_AUTO_SPEC)
  }

  private now(): number {
    return (this.d.now ?? Date.now)()
  }

  /** The profile to start: the chosen one, else the default, when it exists. */
  private profile(): string | null {
    const ids = this.d.profileIds()
    const chosen = this.store.get().profileId ?? BYPASS_AUTO_DEFAULT_PROFILE
    return ids.includes(chosen) ? chosen : null
  }

  private waitReason(): BypassAutoWait | null {
    if (this.d.safeMode) return 'safe-mode'
    if (this.profile() === null) return 'no-profile'
    if (this.d.helperState() === 'not-installed') return 'no-helper'
    if (!this.d.zapretReady()) return 'no-zapret'
    return null
  }

  state(): BypassAutoState {
    const file = this.store.get()
    const activeFor = ourTarget(this.d.bypass.status().autoStartedFor)
    const graceMs = this.d.graceMs ?? BYPASS_AUTO_GRACE_MS
    return {
      enabled: file.enabled,
      profileId: file.profileId,
      effectiveProfileId: this.profile(),
      running: { roblox: this.running.has('roblox'), discord: this.running.has('discord') },
      wait: this.waitReason(),
      activeFor,
      stopAt: activeFor !== null && this.goneSince !== null ? new Date(this.goneSince + graceMs).toISOString() : null,
      atSignIn: this.signIn,
      loadError: this.store.loadError
    }
  }

  /** The page reads the sign-in task when it opens (a schtasks query, read only). */
  async refresh(): Promise<BypassAutoState> {
    this.signIn = await this.d.atSignIn()
    return this.state()
  }

  update(patch: BypassAutoPatch): BypassAutoState {
    this.store.update((f) => applyBypassAutoPatch(f, patch))
    if (patch.enabled !== undefined) this.d.log(`bypass auto start for Roblox and Discord turned ${patch.enabled ? 'on' : 'off'}`)
    // Switching it on while Roblox or Discord already runs starts it at the next snapshot (once).
    if (patch.enabled === true) this.tried = false
    const s = this.state()
    this.d.changed?.(s)
    return s
  }

  resetBroken(): BypassAutoState {
    this.store.resetBroken()
    return this.state()
  }

  /** One process snapshot from the watcher. Overlapping calls are skipped (the next snapshot comes in 2 s). */
  async onSnapshot(processes: readonly ProcessInfo[]): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      await this.step(processes)
    } finally {
      this.busy = false
    }
  }

  private async step(processes: readonly ProcessInfo[]): Promise<void> {
    const now = this.now()
    // The Microsoft Store Roblox runs as Windows10Universal.exe, a name other Store apps share: read its folder.
    const unknown = processes.filter((p) => needsPath(p.name) && !this.pathCache.has(p.pid)).map((p) => p.pid)
    if (unknown.length > 0) {
      try {
        for (const [pid, where] of await this.d.processPaths(unknown)) this.pathCache.set(pid, where)
      } catch (err) {
        // Not retried every 2 s for the same process: it stays "unknown" (not counted) until it exits.
        for (const pid of unknown) this.pathCache.set(pid, null)
        this.d.log(`bypass auto start: could not read program folders (${msg(err)}); Windows10Universal.exe (PID ${unknown.join(', ')}) is not counted as Roblox`)
      }
    }
    const alive = new Set(processes.map((p) => p.pid))
    for (const pid of this.pathCache.keys()) if (!alive.has(pid)) this.pathCache.delete(pid)

    const running = new Set<BypassAutoTarget>()
    for (const p of processes) {
      const target = matchTarget(p.name, () => this.pathCache.get(p.pid) ?? null)
      if (target) running.add(target)
    }
    const before = this.running
    this.running = running
    for (const target of BYPASS_AUTO_TARGETS) {
      if (!running.has(target)) this.since.delete(target)
      else if (!this.since.has(target)) this.since.set(target, now)
    }
    if (running.size === 0) this.tried = false

    const file = this.store.get()
    const status = this.d.bypass.status()
    const ours = ourTarget(status.autoStartedFor)
    const anyOn = file.enabled && running.size > 0
    this.goneSince = ours !== null && !anyOn ? (this.goneSince ?? now) : null

    const action = nextAction({
      now,
      file,
      running,
      since: Object.fromEntries(this.since),
      bypass: status,
      tried: this.tried,
      goneSince: this.goneSince,
      graceMs: this.d.graceMs ?? BYPASS_AUTO_GRACE_MS,
      startDelayMs: this.d.startDelayMs ?? BYPASS_AUTO_START_DELAY_MS
    })
    if (action.kind === 'start') await this.start(action.target)
    else if (action.kind === 'stop') await this.stop()
    if (action.kind !== 'none' || [...BYPASS_AUTO_TARGETS].some((x) => before.has(x) !== running.has(x))) this.d.changed?.(this.state())
  }

  private async start(target: BypassAutoTarget): Promise<void> {
    this.tried = true
    const name = BYPASS_AUTO_LABEL[target]
    const wait = this.waitReason()
    if (wait !== null) {
      // Not set up (no profile, no admin helper, no Zapret files) or safe mode: nothing to start, and not an error worth a notification.
      this.d.log(`bypass auto start: ${name} opened, not started (${wait})`)
      return
    }
    const profileId = this.profile() as string
    try {
      await this.d.bypass.start(profileId, name)
      this.d.log(`bypass auto start: started profile "${profileId}" because ${name} opened`)
      this.d.notify('started', t('dashwarn.auto.notify.startedTitle', { name }), t('dashwarn.auto.notify.startedBody'))
    } catch (err) {
      this.d.log(`bypass auto start: could not start profile "${profileId}" for ${name}: ${msg(err)}`)
      this.d.notify('failed', t('dashwarn.auto.notify.failedTitle', { name }), msg(err))
    }
  }

  private async stop(): Promise<void> {
    this.goneSince = null
    try {
      await this.d.bypass.stop()
      this.d.log('bypass auto start: stopped because Roblox and Discord are closed')
      this.d.notify('stopped', t('dashwarn.auto.notify.stoppedTitle'), t('dashwarn.auto.notify.stoppedBody'))
    } catch (err) {
      this.d.log(`bypass auto start: could not stop the bypass after Roblox and Discord closed: ${msg(err)}`)
      this.d.notify('failed', t('dashwarn.auto.notify.stopFailedTitle'), msg(err))
    }
  }
}
