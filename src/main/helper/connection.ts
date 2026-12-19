/**
 * Keeps the app's connection to the admin helper. The APP owns the pipe:
 * starting the helper means create the pipe server (random name), write a
 * fresh session (pipe + token), run the scheduled task, and wait for the
 * elevated helper to connect and prove itself with the token.
 * The system calls are injected so the state machine is unit tested.
 */
import { EventEmitter } from 'node:events'
import { HELPER_TASK_NAME } from '../../shared/app'
import { t } from '../i18n'
import type { HelperStatus } from '../../shared/types'
import type { HelperClient } from './client'
import type { HelperListener } from './host'
import type { HelperCommand, HelperEvent, HelperResults } from './protocol'
import { newSession, type HelperSession } from './session'
import type { HelperTaskState } from './setup'
import { samePath } from '../data-location' // rename

export class HelperUnavailableError extends Error {
  override name = 'HelperUnavailableError'
}

export interface HelperConnectionDeps {
  safeMode: boolean
  isInstalled: () => Promise<boolean>
  /** Create the pipe server and resolve once it is listening. */
  listen: (pipe: string, token: string) => Promise<HelperListener>
  writeSession: (session: HelperSession) => void
  /** Remove the session file again if the helper never took it. */
  removeSession: () => void
  runTask: () => Promise<void>
  /** Read the task's state when no helper connected in time, so the error names what happened. */
  taskState?: () => Promise<HelperTaskState>
  /** How long to wait for the helper to connect. */
  connectTimeoutMs?: number
  /** Where the helper log is (named in the error text). */
  logPath: string
  log?: (line: string) => void
  // rename: begin
  /**
   * The data folder the registered task passes to the helper (--data-dir), null when it names none. The
   * helper reads its session from that folder, so a task registered before the data folder moved cannot
   * start: the owner is asked to set it up again (it is never re-registered on their behalf).
   */
  taskDataDir?: () => Promise<string | null>
  /** The app's data folder, compared with taskDataDir. */
  dataDir?: string
  // rename: end
  /** Why this app's exe must not run as the helper (normal programs can change it), or null. Checked before every start. */
  installProblem?: () => string | null
}

// rename: begin
/** Why the registered task cannot serve this data folder, in plain words, or null when it can. */
export function helperDataDirProblem(taskDataDir: string | null, dataDir: string): string | null {
  if (taskDataDir === null) return t('datamove.helper.noDir', { task: HELPER_TASK_NAME })
  if (samePath(taskDataDir, dataDir)) return null
  return t('datamove.helper.oldDir', { task: HELPER_TASK_NAME, taskDir: taskDataDir, dir: dataDir })
}
// rename: end

export function helperTimeoutMessage(seconds: number, logPath: string): string {
  return t('main.helper.timeout', { seconds, task: HELPER_TASK_NAME, log: logPath })
}

/** Task Scheduler priorities 7 and up start the process below normal priority. */
const BELOW_NORMAL_TASK_PRIORITY = 7

/**
 * The timeout error, built from what Task Scheduler says about the task:
 *  - still "Running": Windows started the helper but it had not finished starting (a busy PC);
 *  - anything else: the run already ended, with its result code;
 *  - the state could not be read: the general text plus why it could not be read.
 */
export function describeHelperTimeout(
  seconds: number,
  logPath: string,
  task: { state: HelperTaskState } | { error: string } | null
): string {
  if (task === null) return helperTimeoutMessage(seconds, logPath)
  if ('error' in task) return `${helperTimeoutMessage(seconds, logPath)} ${t('main.helper.timeoutNoState', { error: task.error })}`
  const { state, lastResult, priority } = task.state
  if (state === 'Running') {
    const text = t('main.helper.timeoutStarting', { seconds, task: HELPER_TASK_NAME, log: logPath })
    return priority >= BELOW_NORMAL_TASK_PRIORITY ? `${text} ${t('main.helper.timeoutLowPriority', { priority })}` : text
  }
  const result = `${lastResult} (0x${(lastResult >>> 0).toString(16)})`
  return t('main.helper.timeoutEnded', { seconds, task: HELPER_TASK_NAME, state, result, log: logPath })
}

export class HelperConnection extends EventEmitter<{ status: []; event: [HelperEvent] }> {
  private client: HelperClient | null = null
  private pending: Promise<HelperClient> | null = null
  private retiring: Promise<void> | null = null
  private listener: HelperListener | null = null
  private _status: HelperStatus

  constructor(private readonly deps: HelperConnectionDeps) {
    super()
    this._status = deps.safeMode
      ? { state: 'safe-mode', message: t('main.helper.safeModeStatus'), elevated: null, presentMon: null }
      : { state: 'not-installed', message: null, elevated: null, presentMon: null }
  }

  get status(): HelperStatus {
    return this._status
  }

  isConnected(): boolean {
    return this.client !== null && this.client.isOpen()
  }

  private set(patch: Partial<HelperStatus>): void {
    this._status = { ...this._status, ...patch }
    this.emit('status')
  }

  /** Re-check whether the scheduled task exists (read only). */
  async refresh(): Promise<void> {
    if (this.deps.safeMode || this.isConnected() || this.pending) return
    const installed = await this.deps.isInstalled()
    const problem = installed ? (this.deps.installProblem?.() ?? (await this.dataDirProblem())) : null // rename
    if (this.isConnected() || this.pending) return
    if (problem) return this.set({ state: 'error', message: problem }) // rename
    this.set({ state: installed ? 'installed' : 'not-installed', message: null })
  }

  // rename: begin
  private async dataDirProblem(): Promise<string | null> {
    if (!this.deps.taskDataDir || this.deps.dataDir === undefined) return null
    const problem = helperDataDirProblem(await this.deps.taskDataDir(), this.deps.dataDir)
    if (problem) this.deps.log?.(`helper task does not match the data folder: ${problem}`)
    return problem
  }
  // rename: end

  /** Registration changes the next launch only. A bypass may have started during the UAC prompt. */
  async reloadAfterSetup(bypassBusy: () => boolean): Promise<void> {
    if (this.pending) await this.pending.catch(() => undefined)
    if (bypassBusy()) throw new Error(t('main.helper.stopBypass'))
    if (this.client) {
      const previous = this.client
      this.client = null
      previous.close()
      this.retiring = this.waitForTaskExit()
      this.set({ state: 'installed', message: null, elevated: null, presentMon: null })
      await this.retiring
      this.retiring = null
    }
    await this.refresh()
  }

  /** Task Scheduler ignores a new launch while the previous instance is exiting. */
  private async waitForTaskExit(): Promise<void> {
    if (!this.deps.taskState) return
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        if ((await this.deps.taskState()).state !== 'Running') return
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
    } catch (err) {
      this.deps.log?.(`Could not check helper exit: ${String(err)}`)
    }
  }

  /** Connected client, starting the helper if needed. */
  ensure(): Promise<HelperClient> {
    if (this.deps.safeMode) return Promise.reject(new HelperUnavailableError(t('main.helper.safeMode')))
    if (this.client && this.client.isOpen()) return Promise.resolve(this.client)
    if (!this.pending) {
      this.pending = this.start().finally(() => {
        this.pending = null
      })
    }
    return this.pending
  }

  private async start(): Promise<HelperClient> {
    if (this.retiring) await this.retiring
    const log = this.deps.log ?? ((): void => undefined)
    if (!(await this.deps.isInstalled())) {
      this.set({ state: 'not-installed', message: null })
      throw new HelperUnavailableError(t('main.helper.notSetUp'))
    }
    // rename: begin
    const problem = this.deps.installProblem?.() ?? (await this.dataDirProblem())
    if (problem) {
      this.set({ state: 'error', message: problem })
      throw new HelperUnavailableError(problem)
    }
    // rename: end
    this.set({ state: 'starting', message: null })
    const session = newSession()
    let listener: HelperListener | null = null
    let timer: NodeJS.Timeout | null = null
    try {
      try {
        listener = await this.deps.listen(session.pipe, session.token)
      } catch (err) {
        throw new HelperUnavailableError(t('main.helper.noPipe', { error: (err as Error).message, log: this.deps.logPath }))
      }
      this.listener = listener
      this.deps.writeSession(session)
      log('helper session written; running the scheduled task')
      await this.deps.runTask()
      const timeoutMs = this.deps.connectTimeoutMs ?? 20000
      const timedOut = Symbol('timed out')
      const timeout = new Promise<typeof timedOut>((resolve) => {
        timer = setTimeout(() => resolve(timedOut), timeoutMs)
      })
      const raced = await Promise.race([listener.helper, timeout])
      if (raced === timedOut) {
        // A helper that connects after the timeout (e.g. while the task state is read) is told to exit, not left waiting.
        void listener.helper.then(
          (late) => late.close(),
          () => undefined
        )
        throw new HelperUnavailableError(await this.timeoutMessage(timeoutMs))
      }
      const client = raced
      const hello = await client.request({ type: 'hello' })
      if (!hello.elevated) {
        client.close()
        throw new HelperUnavailableError(t('main.helper.notElevated'))
      }
      this.client = client
      client.on('event', (e) => this.emit('event', e))
      client.on('close', () => {
        if (this.client !== client) return
        this.client = null
        log('helper connection closed')
        this.set({ state: 'installed', message: t('main.helper.stopped'), elevated: null })
      })
      this.set({ state: 'connected', message: null, elevated: true, presentMon: hello.presentMon })
      return client
    } catch (err) {
      this.set({ state: 'error', message: (err as Error).message })
      throw err
    } finally {
      if (timer) clearTimeout(timer)
      this.deps.removeSession()
      this.listener = null
      if (listener) await listener.close()
    }
  }

  private async timeoutMessage(timeoutMs: number): Promise<string> {
    const log = this.deps.log ?? ((): void => undefined)
    let task: { state: HelperTaskState } | { error: string } | null = null
    if (this.deps.taskState) {
      try {
        const state = await this.deps.taskState()
        task = { state }
        log(`no helper connected within ${timeoutMs} ms; task state ${state.state}, last result ${state.lastResult}, priority ${state.priority}`)
      } catch (err) {
        task = { error: (err as Error).message }
        log(`no helper connected within ${timeoutMs} ms; reading the task state failed: ${(err as Error).message}`)
      }
    } else {
      log(`no helper connected within ${timeoutMs} ms`)
    }
    return describeHelperTimeout(Math.round(timeoutMs / 1000), this.deps.logPath, task)
  }

  async request<C extends HelperCommand>(command: C, timeoutMs?: number): Promise<HelperResults[C['type']]> {
    const client = await this.ensure()
    return client.request(command, timeoutMs)
  }

  /** Request only if already connected (used for optional extras like FPS). */
  connectedClient(): HelperClient | null {
    return this.isConnected() ? this.client : null
  }

  /** Quit or remove: tell the helper to exit and stop waiting for one. */
  disconnect(): void {
    this.client?.close()
    this.client = null
    if (this.listener) void this.listener.close()
  }
}
