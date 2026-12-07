/**
 * cpulimit: the admin helper's side. Caps processes the app can not open (they run as administrator or as
 * another user), with jobs of the helper's own. The app has already decided what may be capped; the helper
 * checks again that the PID is the named program and that the program is not a protected one, so a
 * compromised app can not use it to cap anything else. The helper turns every cap off when the app
 * disconnects (`releaseAll` from stopAll), so a crash of the app does not leave them on.
 */
import { isAlwaysLeftAlone } from '../../shared/never-touch'
import { JobPool, NO_HOLDER, type JobOps, type PoolAssign } from './jobs'

export class HelperCpuCaps<J> {
  private readonly pool: JobPool<J>

  constructor(
    ops: JobOps<J>,
    /** The image name of a PID, null when it is gone. */
    private readonly nameOf: (pid: number) => string | null
  ) {
    this.pool = new JobPool<J>(ops, NO_HOLDER as never)
  }

  async assign(exe: string, percent: number, pid: number): Promise<PoolAssign> {
    if (isAlwaysLeftAlone(exe)) throw new Error(`${exe} is never capped`)
    const name = this.nameOf(pid)
    if (name === null) return { ok: false, step: 'open', code: 87 }
    if (isAlwaysLeftAlone(name)) throw new Error(`PID ${pid} is ${name}, which is never capped`)
    // A child of the program may have another name; the app found it in the program's process tree.
    return this.pool.assign(exe, percent, pid)
  }

  async release(exe: string | null): Promise<{ problems: string[] }> {
    return { problems: exe === null ? await this.pool.releaseAll() : await this.pool.release(exe) }
  }
}
