/**
 * dpcdoc: the admin helper's side of the stutter driver finder. Starts and stops Vizor's own Windows Performance
 * Recorder instance (src/main/dpcdoc/wpr.ts), reads the trace into a small per-driver summary and deletes every
 * file again. Only three commands reach it (dpcdoc.start with a bounded length, dpcdoc.stop, dpcdoc.cancel).
 *
 * The trace is always ended:
 *  - stop or cancel from the app;
 *  - a timer of its own (the recording length plus a margin) if the app never asks;
 *  - stopAll when the app quits or the connection drops;
 *  - at the next helper start, when files are left in the work folder (a crash, a power cut): the instance is
 *    cancelled and the folder emptied.
 * The work folder is %ProgramFiles%\Vizor-helper\dpcdoc, locked down to SYSTEM and Administrators like the
 * PresentMon copy, so no ordinary program can swap the profile or read the trace.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { DpcRaw } from '../shared/dpcdoc'
import { ExecError, runFile } from '../main/exec'
import { WPR_PROFILE, WPR_PROFILE_FILE, WPR_TRACE_FILE, wprCancelArgs, wprExe, wprOutputText, wprStartArgs, wprStopArgs } from '../main/dpcdoc/wpr'

/** How long wpr may take to start, to stop and merge, and to cancel. */
export const WPR_START_MS = 90_000
export const WPR_STOP_MS = 300_000
export const WPR_CANCEL_MS = 60_000
/** The helper cancels a recording itself this long after its planned end if no stop arrived. */
export const SELF_STOP_MARGIN_MS = 120_000

export interface DpcDocDeps {
  workDir: string
  wpr: string
  run: (file: string, args: readonly string[], timeoutMs: number) => Promise<{ stdout: string; stderr: string }>
  /** Create the work folder if needed and lock it down to SYSTEM and Administrators. */
  prepareDir: (dir: string) => Promise<void>
  writeFile: (file: string, text: string) => void
  /** Names of the files in a folder (an empty list when the folder does not exist). */
  list: (dir: string) => string[]
  /** Delete one file or folder (recursively); raises when it can not. */
  remove: (file: string) => void
  read: (file: string) => DpcRaw
  log: (line: string) => void
  setTimer: (ms: number, fn: () => void) => () => void
  now: () => number
}

/** What wpr said, or the error's own text. */
function wprFailure(err: unknown): string {
  if (err instanceof ExecError) {
    const said = wprOutputText(err.stdout, err.stderr)
    const code = err.exitCode === null ? (err.timedOut ? 'it did not finish in time' : 'no exit code') : `exit code ${err.exitCode >>> 0 > 0x7fffffff ? `0x${(err.exitCode >>> 0).toString(16)}` : err.exitCode}`
    return said === '' ? code : `${code}; it said: ${said}`
  }
  return (err as Error).message
}

export class HelperDpcDoc {
  private recording: { seconds: number; startedAt: number; cancelTimer: () => void } | null = null
  /** A start, stop or cancel in progress: one at a time. */
  private busy = false

  constructor(private readonly deps: DpcDocDeps) {}

  get active(): boolean {
    return this.recording !== null
  }

  private async exclusive<T>(what: string, fn: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error(`the stutter test is busy; ${what} has to wait until it is done`)
    this.busy = true
    try {
      return await fn()
    } finally {
      this.busy = false
    }
  }

  /** Delete everything in the work folder; every failure is raised together. */
  private emptyWorkDir(): void {
    const problems: string[] = []
    for (const name of this.deps.list(this.deps.workDir)) {
      try {
        this.deps.remove(path.join(this.deps.workDir, name))
      } catch (err) {
        problems.push(`${name}: ${(err as Error).message}`)
      }
    }
    if (problems.length > 0) throw new Error(`could not delete the trace files: ${problems.join('; ')}`)
  }

  start(seconds: number): Promise<{ startedAt: number }> {
    return this.exclusive('starting', async () => {
      if (this.recording) throw new Error('a stutter test is already recording')
      const { workDir } = this.deps
      await this.deps.prepareDir(workDir)
      this.emptyWorkDir()
      this.deps.writeFile(path.join(workDir, WPR_PROFILE_FILE), WPR_PROFILE)
      this.deps.log(`dpcdoc: starting a ${seconds} s kernel trace (DPC, ISR, image rundown) with wpr`)
      try {
        await this.deps.run(this.deps.wpr, wprStartArgs(workDir), WPR_START_MS)
      } catch (err) {
        const why = wprFailure(err)
        this.deps.log(`dpcdoc: wpr -start failed: ${why}`)
        this.emptyWorkDir()
        throw new Error(`Windows Performance Recorder could not start the trace (${why})`, { cause: err })
      }
      const startedAt = this.deps.now()
      const cancelTimer = this.deps.setTimer(seconds * 1000 + SELF_STOP_MARGIN_MS, () => {
        this.deps.log('dpcdoc: no stop arrived in time; cancelling the trace')
        void this.cancel().catch((err: unknown) => this.deps.log(`dpcdoc: cancelling the forgotten trace failed: ${(err as Error).message}`))
      })
      this.recording = { seconds, startedAt, cancelTimer }
      return { startedAt }
    })
  }

  stop(): Promise<DpcRaw> {
    return this.exclusive('stopping', async () => {
      const rec = this.recording
      if (!rec) throw new Error('no stutter test is recording')
      rec.cancelTimer()
      this.recording = null
      const { workDir } = this.deps
      try {
        try {
          await this.deps.run(this.deps.wpr, wprStopArgs(workDir), WPR_STOP_MS)
        } catch (err) {
          const why = wprFailure(err)
          this.deps.log(`dpcdoc: wpr -stop failed: ${why}`)
          let alsoCancel = ''
          try {
            await this.cancelInstance()
          } catch (cancelErr) {
            alsoCancel = `; ${(cancelErr as Error).message}`
          }
          throw new Error(`Windows Performance Recorder could not stop and save the trace (${why})${alsoCancel}`, { cause: err })
        }
        const t0 = this.deps.now()
        const raw = this.deps.read(path.join(workDir, WPR_TRACE_FILE))
        this.deps.log(
          `dpcdoc: read the trace in ${this.deps.now() - t0} ms: ${raw.events} events, ${raw.dpcIsrEvents} DPC/ISR, ${raw.images} drivers named, ${raw.modules.length} with DPC/ISR time, lost ${raw.eventsLost} events / ${raw.buffersLost} buffers`
        )
        return raw
      } finally {
        this.emptyWorkDir()
      }
    })
  }

  /** Run wpr -cancel for Vizor's instance; a failure is logged and raised. */
  private async cancelInstance(): Promise<void> {
    try {
      await this.deps.run(this.deps.wpr, wprCancelArgs(), WPR_CANCEL_MS)
    } catch (err) {
      const why = wprFailure(err)
      this.deps.log(`dpcdoc: wpr -cancel failed: ${why}`)
      throw new Error(`Windows Performance Recorder could not cancel the trace (${why})`, { cause: err })
    }
  }

  cancel(): Promise<{ cancelled: boolean }> {
    return this.exclusive('cancelling', async () => {
      const rec = this.recording
      if (!rec) return { cancelled: false }
      rec.cancelTimer()
      this.recording = null
      try {
        await this.cancelInstance()
      } finally {
        this.emptyWorkDir()
      }
      this.deps.log('dpcdoc: trace cancelled and its files deleted')
      return { cancelled: true }
    })
  }

  /** At helper start: files left in the work folder mean a trace of an earlier run may still be recording. */
  async sweep(): Promise<boolean> {
    const left = this.deps.list(this.deps.workDir)
    if (left.length === 0) return false
    this.deps.log(`dpcdoc: found ${left.length} file(s) of an earlier stutter test; cancelling its trace and deleting them`)
    try {
      await this.deps.run(this.deps.wpr, wprCancelArgs(), WPR_CANCEL_MS)
    } catch (err) {
      // Usually "no trace is running" (the earlier run ended it before it crashed); logged, the files still go.
      this.deps.log(`dpcdoc: wpr -cancel at start: ${wprFailure(err)}`)
    }
    this.emptyWorkDir()
    return true
  }
}

/** The real folder, wpr.exe and disk operations. */
export function realDpcDocDeps(log: (line: string) => void, opts: { prepareDir: (dir: string) => Promise<void>; read: (file: string) => DpcRaw }): DpcDocDeps {
  return {
    workDir: path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Vizor-helper', 'dpcdoc'),
    wpr: wprExe(),
    run: (file, args, ms) => runFile(file, args, ms),
    prepareDir: opts.prepareDir,
    writeFile: (file, text) => fs.writeFileSync(file, text, 'utf8'),
    list: (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []),
    remove: (file) => fs.rmSync(file, { recursive: true, force: true }),
    read: opts.read,
    log,
    setTimer: (ms, fn) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    },
    now: () => Date.now()
  }
}
