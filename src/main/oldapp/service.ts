/**
 * The old "Game Control Center" cleanup: detection at start (read only), the card's hide choices
 * (oldapp.json) and the one removal button. Every step that touches the PC goes through the injected
 * deps, so tests and safe mode use fakes.
 *
 * Removal, in order, stopping at the first failure:
 *   1. refuse while the old app (or its elevated helper) is running;
 *   2. check each uninstall command (planUninstall) and that the data folder will be kept;
 *   3. run the old uninstaller silently with the exact command from its registry entry, then wait until
 *      its entry is gone (an NSIS uninstaller copies itself to %TEMP% and returns before it is done);
 *   4. delete the old helper task through Vizor's admin helper (`legacy.helperTask.delete`);
 *   5. read everything again: the entries and the task must be gone, the data folder must still be there.
 */
import path from 'node:path'
import { LEGACY_HELPER_TASK_NAME, LEGACY_EXE_NAME, OLDAPP_FILE, OLDAPP_FILE_VERSION, defaultOldAppFile, dismissedState, oldAppFileSchema } from '../../shared/oldapp'
import type { OldAppEntry, OldAppFile, OldAppRun, OldAppStatus, OldAppStep, OldAppTask } from '../../shared/oldapp'
import { DATA_FILE } from '../../shared/app'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { planUninstall, type UninstallPlan } from './detect'
import { t } from '../i18n'

const SPEC: VersionedFileSpec<OldAppFile> = {
  label: OLDAPP_FILE,
  version: OLDAPP_FILE_VERSION,
  schema: oldAppFileSchema,
  migrations: {},
  createDefault: defaultOldAppFile
}

export interface OldAppDeps {
  filePath: string
  currentVersion: string
  /** %APPDATA%\game-control-center: must survive the uninstall. */
  legacyDataDir: string
  readEntries: () => Promise<OldAppEntry[]>
  readTask: () => Promise<OldAppTask | null>
  /** PIDs of running processes named "Game Control Center.exe". */
  runningPids: () => Promise<number[]>
  exists: (file: string) => boolean
  /** Starts the uninstaller and returns its exit code (null when it gave none). */
  runUninstaller: (exe: string, args: readonly string[]) => Promise<number | null>
  /** `legacy.helperTask.delete` through the admin helper. */
  deleteTask: () => Promise<{ removed: boolean }>
  sleep: (ms: number) => Promise<void>
  now: () => Date
  log: (line: string) => void
  /** How long to wait for the uninstall entry to disappear (default 3 minutes). */
  uninstallWaitMs?: number
  /** After a non-zero exit code (the Windows prompt was declined, for example), wait only this long (default 8 s). */
  failedExitWaitMs?: number
  pollMs?: number
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export class OldAppService {
  private readonly store: VersionedStore<OldAppFile>
  private entries: OldAppEntry[] = []
  private task: OldAppTask | null = null
  private runningPids: number[] = []
  private registryError: string | null = null
  private taskError: string | null = null
  private checked = false
  private busy = false
  private lastRun: OldAppRun | null = null
  private checking: Promise<void> | null = null

  constructor(private readonly d: OldAppDeps) {
    this.store = VersionedStore.open(d.filePath, SPEC)
  }

  /** The status; the first call waits for the check that started with the app. */
  async status(): Promise<OldAppStatus> {
    if (!this.checked) await this.refresh()
    return this.snapshot()
  }

  /** Reads everything again (read only). Concurrent calls share one read. */
  async refresh(): Promise<OldAppStatus> {
    if (!this.checking) {
      this.checking = this.detect().finally(() => {
        this.checking = null
      })
    }
    await this.checking
    return this.snapshot()
  }

  private async detect(): Promise<void> {
    const [entries, task, pids] = await Promise.allSettled([this.d.readEntries(), this.d.readTask(), this.d.runningPids()])
    if (entries.status === 'fulfilled') {
      this.entries = entries.value
      this.registryError = null
    } else {
      this.registryError = t('oldapp.error.registry', { error: message(entries.reason) })
      this.d.log(`old app check: registry could not be read: ${message(entries.reason)}`)
    }
    if (task.status === 'fulfilled') {
      this.task = task.value
      this.taskError = null
    } else {
      this.taskError = t('oldapp.error.task', { error: message(task.reason) })
      this.d.log(`old app check: task "${LEGACY_HELPER_TASK_NAME}" could not be read: ${message(task.reason)}`)
    }
    if (pids.status === 'fulfilled') this.runningPids = pids.value
    else this.d.log(`old app check: process list could not be read: ${message(pids.reason)}`)
    if (!this.checked) this.d.log(`old app check: ${this.entries.length} uninstall entr${this.entries.length === 1 ? 'y' : 'ies'}, task ${this.task ? 'registered' : 'not registered'}`)
    this.checked = true
  }

  snapshot(): OldAppStatus {
    const file = this.store.get()
    const dismissed = dismissedState(file, this.d.currentVersion)
    const found = this.entries.length > 0 || this.task !== null
    return {
      checked: this.checked,
      entries: this.entries,
      task: this.task,
      runningPids: this.runningPids,
      registryError: this.registryError,
      taskError: this.taskError,
      found,
      dismissed,
      show: found && dismissed === 'none',
      busy: this.busy,
      lastRun: this.lastRun,
      fileError: this.store.loadError
    }
  }

  /** "Not now" (until the next version) or "Don't ask again". */
  dismiss(kind: 'version' | 'never'): OldAppStatus {
    this.store.update((f) => (kind === 'never' ? { ...f, neverAsk: true } : { ...f, hiddenForVersion: this.d.currentVersion }))
    this.d.log(`old app card hidden: ${kind === 'never' ? "don't ask again" : `not now (version ${this.d.currentVersion})`}`)
    return this.snapshot()
  }

  resetBroken(): OldAppStatus {
    const aside = this.store.resetBroken()
    this.d.log(`${OLDAPP_FILE} could not be read; moved to ${aside}`)
    return this.snapshot()
  }

  /** The one button. Never throws for a step that fails: the run's steps say what happened. */
  async remove(): Promise<OldAppStatus> {
    if (this.busy) throw new Error(t('oldapp.error.busy'))
    this.busy = true
    const steps: OldAppStep[] = []
    const log: string[] = []
    const note = (line: string): void => {
      log.push(`${this.d.now().toISOString()} ${line}`)
      this.d.log(`old app removal: ${line}`)
    }
    const step = (s: OldAppStep): void => {
      steps.push(s)
      note(`[${s.id}] ${s.state}: ${s.text}`)
    }
    try {
      await this.runSteps(step, note)
    } catch (err) {
      // A step's own failure is already a step; this is an unexpected one (a read that failed, for example).
      step({ id: steps.length === 0 ? 'running' : (steps[steps.length - 1] as OldAppStep).id, state: 'failed', text: t('oldapp.error.unexpected', { error: message(err) }) })
    } finally {
      this.busy = false
    }
    this.lastRun = { at: this.d.now().toISOString(), ok: steps.every((s) => s.state !== 'failed'), steps, log }
    return this.snapshot()
  }

  private async runSteps(step: (s: OldAppStep) => void, note: (line: string) => void): Promise<void> {
    await this.refresh()
    if (this.registryError) throw new Error(this.registryError)
    if (this.taskError) throw new Error(this.taskError)
    if (this.entries.length === 0 && this.task === null) {
      step({ id: 'verify', state: 'ok', text: t('oldapp.step.nothing') })
      return
    }

    // 1. not while the old app runs
    const pids = await this.d.runningPids()
    this.runningPids = pids
    if (pids.length > 0) {
      step({ id: 'running', state: 'failed', text: t('oldapp.step.running', { exe: LEGACY_EXE_NAME, pids: pids.join(', ') }) })
      return
    }
    step({ id: 'running', state: 'ok', text: t('oldapp.step.notRunning') })

    // 2. safety: every command is the old uninstaller, and none deletes the settings
    const plans: { entry: OldAppEntry; plan: Extract<UninstallPlan, { ok: true }> }[] = []
    for (const entry of this.entries) {
      const plan = planUninstall(entry, this.d.exists)
      if (!plan.ok) {
        step({ id: 'safety', state: 'failed', text: plan.reason })
        return
      }
      note(`entry ${entry.key}: will run ${plan.source} -> "${plan.exe}" ${plan.args.join(' ')}`)
      plans.push({ entry, plan })
    }
    if (this.task && !this.task.looksLikeHelper) {
      step({ id: 'safety', state: 'failed', text: t('oldapp.refuse.taskNotHelper', { task: LEGACY_HELPER_TASK_NAME, command: this.task.command ?? '?' }) })
      return
    }
    const dataFile = path.join(this.d.legacyDataDir, DATA_FILE)
    const dataBefore = this.d.exists(dataFile)
    note(`data folder ${this.d.legacyDataDir}: ${dataBefore ? 'has data.json' : 'no data.json'}`)
    step({ id: 'safety', state: 'ok', text: plans.length > 0 ? t('oldapp.step.safe', { folder: this.d.legacyDataDir }) : t('oldapp.step.safeTaskOnly') })

    // 3. the uninstaller(s)
    if (plans.length === 0) {
      step({ id: 'uninstall', state: 'skipped', text: t('oldapp.step.noEntry') })
    }
    for (const { entry, plan } of plans) {
      let code: number | null
      try {
        code = await this.d.runUninstaller(plan.exe, plan.args)
      } catch (err) {
        step({ id: 'uninstall', state: 'failed', text: t('oldapp.step.uninstallStartFailed', { error: message(err) }) })
        return
      }
      note(`uninstaller exited with code ${code === null ? 'none' : code}`)
      const gone = await this.waitForEntryGone(entry, code === 0 || code === null ? (this.d.uninstallWaitMs ?? 180_000) : (this.d.failedExitWaitMs ?? 8_000))
      if (!gone) {
        step({
          id: 'uninstall',
          state: 'failed',
          text: code !== 0 && code !== null ? t('oldapp.step.uninstallDeclined', { code }) : t('oldapp.step.uninstallStillThere')
        })
        return
      }
      step({ id: 'uninstall', state: 'ok', text: t('oldapp.step.uninstalled', { name: entry.displayName || entry.key }) })
    }

    // 4. the old helper task, through the admin helper
    if (this.task === null) {
      step({ id: 'task', state: 'skipped', text: t('oldapp.step.noTask') })
    } else {
      try {
        const r = await this.d.deleteTask()
        step({ id: 'task', state: 'ok', text: r.removed ? t('oldapp.step.taskDeleted', { task: LEGACY_HELPER_TASK_NAME }) : t('oldapp.step.taskAlreadyGone') })
      } catch (err) {
        step({ id: 'task', state: 'failed', text: t('oldapp.step.taskFailed', { error: message(err) }) })
        return
      }
    }

    // 5. read everything again
    await this.refresh()
    if (this.registryError) throw new Error(this.registryError)
    if (this.taskError) throw new Error(this.taskError)
    const left: string[] = []
    if (this.entries.length > 0) left.push(t('oldapp.left.app'))
    if (this.task !== null) left.push(t('oldapp.left.task'))
    step(left.length === 0 ? { id: 'verify', state: 'ok', text: t('oldapp.step.verified') } : { id: 'verify', state: 'failed', text: t('oldapp.step.left', { what: left.join(', ') }) })
    for (const { plan } of plans) {
      if (this.d.exists(plan.exe)) note(`note: "${plan.exe}" is still on disk`)
    }
    const dataAfter = this.d.exists(dataFile)
    if (dataBefore && !dataAfter) step({ id: 'data', state: 'failed', text: t('oldapp.step.dataGone', { folder: this.d.legacyDataDir }) })
    else step({ id: 'data', state: 'ok', text: dataBefore ? t('oldapp.step.dataKept', { folder: this.d.legacyDataDir }) : t('oldapp.step.dataNone') })
  }

  private async waitForEntryGone(entry: OldAppEntry, waitMs: number): Promise<boolean> {
    const poll = this.d.pollMs ?? 1000
    const until = this.d.now().getTime() + waitMs
    for (;;) {
      const entries = await this.d.readEntries()
      if (!entries.some((e) => e.key.toLowerCase() === entry.key.toLowerCase())) return true
      if (this.d.now().getTime() >= until) return false
      await this.d.sleep(poll)
    }
  }
}
