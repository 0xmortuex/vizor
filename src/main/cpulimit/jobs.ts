/**
 * cpulimit: the jobs of one session, per program. Used by the app (with the guard holding a copy of each
 * job) and by the admin helper (for processes the app can not open; the helper turns its caps off when the
 * app disconnects).
 *
 * A process goes into its program's job. When another program's job already holds it (browsers put their
 * sandboxed processes in jobs of their own), Windows only lets it into an EMPTY job, which then nests under
 * the other one: such a process gets a job of its own with the same cap. When even that is refused (a job
 * that does not allow nesting), the process is reported as not capped, with the Win32 error.
 *
 * Releasing turns the cap off BEFORE the handle is closed: a job outlives its last handle while a process
 * is still in it, and so would its cap.
 */
import type { NativeAssign } from './native'

/** The native calls (real: native.ts; tests and safe mode: MemoryJobOps). */
export interface JobOps<J> {
  create(percent: number): J
  setRate(job: J, percent: number | null): void
  assign(job: J, pid: number): NativeAssign
  inJob(job: J, pid: number): boolean | null
  close(job: J): void
}

/** Where a copy of each job is held so the cap comes off when this process dies (the app's guard). */
export interface JobHolder<J> {
  hold(job: J): Promise<void>
  drop(job: J): Promise<void>
}

export const NO_HOLDER: JobHolder<unknown> = { hold: async () => undefined, drop: async () => undefined }

export type PoolAssign = { ok: true; route: 'app' | 'own-job'; already: boolean } | { ok: false; step: 'open' | 'assign'; code: number }

interface AppJobs<J> {
  percent: number
  main: J | null
  /** Jobs of single processes another program's job already held, by PID. */
  own: Map<number, J>
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class JobPool<J> {
  private readonly apps = new Map<string, AppJobs<J>>()

  constructor(
    private readonly ops: JobOps<J>,
    private readonly holder: JobHolder<J>
  ) {}

  private entry(app: string, percent: number): AppJobs<J> {
    const key = app.toLowerCase()
    let e = this.apps.get(key)
    if (!e) {
      e = { percent, main: null, own: new Map() }
      this.apps.set(key, e)
    }
    if (e.percent !== percent) throw new Error(`cpulimit: ${app} is capped at ${e.percent}% in this session; release it before capping it at ${percent}%`)
    return e
  }

  /** A new capped job, held by the holder BEFORE any process goes in. */
  private async newJob(percent: number): Promise<J> {
    const job = this.ops.create(percent)
    try {
      await this.holder.hold(job)
    } catch (err) {
      this.ops.setRate(job, null)
      this.ops.close(job)
      throw err
    }
    return job
  }

  async assign(app: string, percent: number, pid: number): Promise<PoolAssign> {
    const e = this.entry(app, percent)
    if (e.own.has(pid)) return { ok: true, route: 'own-job', already: true }
    if (!e.main) e.main = await this.newJob(percent)
    const r = this.ops.assign(e.main, pid)
    if (r.ok) return { ok: true, route: 'app', already: r.already }
    if (r.step === 'open') return r
    // In another job already: an empty job of its own can nest under that one.
    const job = await this.newJob(percent)
    const again = this.ops.assign(job, pid)
    if (again.ok) {
      e.own.set(pid, job)
      return { ok: true, route: 'own-job', already: false }
    }
    await this.dispose(job)
    return again.step === 'open' ? again : { ok: false, step: 'assign', code: again.code }
  }

  /** True when one of the program's jobs holds the process. */
  contains(app: string, pid: number): boolean {
    const e = this.apps.get(app.toLowerCase())
    if (!e) return false
    if (e.own.has(pid)) return true
    return e.main !== null && this.ops.inJob(e.main, pid) === true
  }

  /** Forget the own-job of a process that exited (its job is turned off and closed). */
  async forget(app: string, pid: number): Promise<void> {
    const e = this.apps.get(app.toLowerCase())
    const job = e?.own.get(pid)
    if (!e || job === undefined) return
    e.own.delete(pid)
    await this.dispose(job)
  }

  /** Cap off, copy dropped, handle closed. Raises with what failed. */
  private async dispose(job: J): Promise<void> {
    const problems: string[] = []
    try {
      this.ops.setRate(job, null)
    } catch (err) {
      problems.push(msg(err))
    }
    try {
      await this.holder.drop(job)
    } catch (err) {
      problems.push(msg(err))
    }
    try {
      this.ops.close(job)
    } catch (err) {
      problems.push(msg(err))
    }
    if (problems.length > 0) throw new Error(problems.join('; '))
  }

  /** Turn the program's caps off and close its jobs. Returns what failed (empty = all off). */
  async release(app: string): Promise<string[]> {
    const key = app.toLowerCase()
    const e = this.apps.get(key)
    if (!e) return []
    this.apps.delete(key)
    const problems: string[] = []
    for (const job of [...(e.main !== null ? [e.main] : []), ...e.own.values()]) {
      try {
        await this.dispose(job)
      } catch (err) {
        problems.push(`${app}: ${msg(err)}`)
      }
    }
    return problems
  }

  async releaseAll(): Promise<string[]> {
    const problems: string[] = []
    for (const app of [...this.apps.keys()]) problems.push(...(await this.release(app)))
    return problems
  }

  /** The programs with a job now (lower case). */
  heldApps(): string[] {
    return [...this.apps.keys()]
  }
}

// ---- in memory (tests and safe mode) -----------------------------------------------------------------

export interface MemoryJob {
  id: number
  percent: number | null
  pids: Set<number>
  closed: boolean
}

/**
 * Jobs in memory: nothing on the PC changes. `openCode` / `inOtherJob` make a PID behave like a process
 * Vizor can not open (e.g. 5 = it runs as administrator) or one another program's job holds; `noNesting`
 * makes even an empty job be refused.
 */
export class MemoryJobOps implements JobOps<MemoryJob> {
  readonly jobs: MemoryJob[] = []
  readonly openCode = new Map<number, number>()
  readonly inOtherJob = new Set<number>()
  readonly noNesting = new Set<number>()
  private seq = 0

  create(percent: number): MemoryJob {
    const j: MemoryJob = { id: ++this.seq, percent, pids: new Set(), closed: false }
    this.jobs.push(j)
    return j
  }

  setRate(job: MemoryJob, percent: number | null): void {
    if (job.closed) throw new Error(`job ${job.id} is closed`)
    job.percent = percent
  }

  assign(job: MemoryJob, pid: number): NativeAssign {
    const code = this.openCode.get(pid)
    if (code !== undefined) return { ok: false, step: 'open', code }
    if (job.pids.has(pid)) return { ok: true, already: true }
    if (this.noNesting.has(pid)) return { ok: false, step: 'assign', code: 5 }
    if (this.inOtherJob.has(pid) && job.pids.size > 0) return { ok: false, step: 'assign', code: 5 }
    job.pids.add(pid)
    return { ok: true, already: false }
  }

  inJob(job: MemoryJob, pid: number): boolean | null {
    return job.pids.has(pid)
  }

  close(job: MemoryJob): void {
    job.closed = true
  }

  /** The cap a process is under now (the lowest of its open jobs), or null. */
  capOf(pid: number): number | null {
    const caps = this.jobs.filter((j) => j.pids.has(pid) && j.percent !== null).map((j) => j.percent as number)
    return caps.length === 0 ? null : Math.min(...caps)
  }

  /** A process started by `parent` joins the parent's jobs, as Windows does. */
  spawnChild(parent: number, child: number): void {
    for (const j of this.jobs) if (j.pids.has(parent) && !j.closed) j.pids.add(child)
  }
}
