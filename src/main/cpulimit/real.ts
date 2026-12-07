/** cpulimit: the real job calls as JobOps (native.ts), shared by the app and the admin helper. */
import { assignProcess, closeJob, createCappedJob, processInJob, setRate, type NativeJob } from './native'
import type { JobOps } from './jobs'

export const nativeJobOps: JobOps<NativeJob> = {
  create: (percent) => createCappedJob(percent),
  setRate: (job, percent) => setRate(job, percent),
  assign: (job, pid) => assignProcess(job, pid),
  inJob: (job, pid) => processInJob(job, pid),
  close: (job) => closeJob(job)
}
