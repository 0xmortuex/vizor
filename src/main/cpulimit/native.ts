/**
 * cpulimit: the Win32 job object calls, through koffi (the same route as src/main/native/win32.ts: a
 * prebuilt FFI module, nothing compiled, nothing injected into other processes). Loaded lazily, so tests
 * and safe mode never touch it. The admin helper uses the same functions for processes the app can not
 * open (src/helper/handlers.ts, `cpulimit.*` commands).
 *
 *  - CreateJobObjectW(NULL, NULL): an unnamed job, one per app (plus one per process that another
 *    program's job already holds, see jobs.ts).
 *  - SetInformationJobObject(JobObjectExtendedLimitInformation): ONLY JOB_OBJECT_LIMIT_BREAKAWAY_OK, so a
 *    program that starts its children outside its job (browsers do this for their sandbox) keeps working.
 *    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE is never set: closing the job never ends a process.
 *  - SetInformationJobObject(JobObjectCpuRateControlInformation): ENABLE | HARD_CAP with CpuRate in
 *    1/100 of a percent of the whole CPU; ControlFlags 0 turns the cap off.
 *  - OpenProcess(SET_QUOTA | TERMINATE | QUERY_LIMITED) + AssignProcessToJobObject + IsProcessInJob.
 *    TERMINATE is required by AssignProcessToJobObject; Vizor never terminates anything.
 *  - DuplicateHandle: a copy of each job handle goes to the guard process (guard.ts), which turns the
 *    cap off when Vizor stops without doing it itself.
 *
 * What Windows does when the last job handle closes: the job is NOT destroyed while a process is still
 * in it, and its CPU cap stays in force until those processes exit. That is why every release turns the
 * rate control off before closing, and why the guard exists.
 */
import koffi from 'koffi'

const PROCESS_TERMINATE = 0x0001
const PROCESS_DUP_HANDLE = 0x0040
const PROCESS_SET_QUOTA = 0x0100
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const DUPLICATE_SAME_ACCESS = 0x2

/** BREAKAWAY_OK is only accepted through the extended structure (the basic one fails with error 87). */
export const JobObjectExtendedLimitInformation = 9
export const JobObjectCpuRateControlInformation = 15
export const JOB_OBJECT_LIMIT_BREAKAWAY_OK = 0x00000800
export const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
export const JOB_OBJECT_CPU_RATE_CONTROL_ENABLE = 0x1
export const JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP = 0x4

/** The only limit flags Vizor ever sets on a job. Checked by a test: never KILL_ON_JOB_CLOSE. */
export const VIZOR_JOB_LIMIT_FLAGS = JOB_OBJECT_LIMIT_BREAKAWAY_OK

export const ERROR_ACCESS_DENIED = 5
export const ERROR_INVALID_PARAMETER = 87

/** JOBOBJECT_EXTENDED_LIMIT_INFORMATION on x64 is 144 bytes; BasicLimitInformation.LimitFlags is the DWORD at offset 16. */
const EXTENDED_LIMIT_DWORDS = 36
const LIMIT_FLAGS_INDEX = 4

/** percent (whole %) as JOBOBJECT_CPU_RATE_CONTROL_INFORMATION.CpuRate (1/100 %). */
export function cpuRateFor(percent: number): number {
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) throw new Error(`cpulimit: ${String(percent)} is not a CPU percentage`)
  return percent * 100
}

/** The two DWORDs of JOBOBJECT_CPU_RATE_CONTROL_INFORMATION: a hard cap, or (null) no cap. */
export function rateControlWords(percent: number | null): [number, number] {
  if (percent === null) return [0, 0]
  return [JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP, cpuRateFor(percent)]
}

export class Win32CallError extends Error {
  override name = 'Win32CallError'
  constructor(
    readonly call: string,
    readonly code: number
  ) {
    super(`${call} failed (Win32 error ${code})`)
  }
}

interface Bindings {
  CreateJobObjectW: (attrs: null, name: null) => unknown
  SetInformationJobObject: (job: unknown, cls: number, info: Uint32Array, len: number) => number
  QueryInformationJobObject: (job: unknown, cls: number, info: Uint32Array, len: number, ret: null) => number
  AssignProcessToJobObject: (job: unknown, proc: unknown) => number
  IsProcessInJob: (proc: unknown, job: unknown, result: Int32Array) => number
  OpenProcess: (access: number, inherit: number, pid: number) => unknown
  CloseHandle: (h: unknown) => number
  GetCurrentProcess: () => unknown
  DuplicateHandle: (srcProc: unknown, src: unknown, dstProc: unknown, out: unknown[], access: number, inherit: number, options: number) => number
  GetLastError: () => number
}

let bindings: Bindings | null = null

function load(): Bindings {
  if (bindings) return bindings
  const k = koffi.load('kernel32.dll')
  bindings = {
    CreateJobObjectW: k.func('void * __stdcall CreateJobObjectW(void *attrs, const char16_t *name)'),
    SetInformationJobObject: k.func('int __stdcall SetInformationJobObject(void *job, int cls, uint32_t *info, uint32_t len)'),
    QueryInformationJobObject: k.func('int __stdcall QueryInformationJobObject(void *job, int cls, _Out_ uint32_t *info, uint32_t len, void *ret)'),
    AssignProcessToJobObject: k.func('int __stdcall AssignProcessToJobObject(void *job, void *proc)'),
    IsProcessInJob: k.func('int __stdcall IsProcessInJob(void *proc, void *job, _Out_ int32_t *result)'),
    OpenProcess: k.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
    CloseHandle: k.func('int __stdcall CloseHandle(void *h)'),
    GetCurrentProcess: k.func('void * __stdcall GetCurrentProcess()'),
    DuplicateHandle: k.func('int __stdcall DuplicateHandle(void *srcProc, void *src, void *dstProc, _Out_ void **out, uint32_t access, int inherit, uint32_t options)'),
    GetLastError: k.func('uint32_t __stdcall GetLastError()')
  } as Bindings
  return bindings
}

/** An open job handle (opaque). */
export interface NativeJob {
  readonly handle: unknown
}

/** A new unnamed job with BREAKAWAY_OK and a hard cap of `percent`. Raises with the Win32 error. */
export function createCappedJob(percent: number): NativeJob {
  const b = load()
  const h = b.CreateJobObjectW(null, null)
  if (!h) throw new Win32CallError('CreateJobObjectW', b.GetLastError())
  try {
    const basic = new Uint32Array(EXTENDED_LIMIT_DWORDS)
    basic[LIMIT_FLAGS_INDEX] = VIZOR_JOB_LIMIT_FLAGS
    if (!b.SetInformationJobObject(h, JobObjectExtendedLimitInformation, basic, basic.byteLength)) throw new Win32CallError('SetInformationJobObject(limits)', b.GetLastError())
    setRate({ handle: h }, percent)
    return { handle: h }
  } catch (err) {
    b.CloseHandle(h)
    throw err
  }
}

/** Set the hard cap (percent) or turn it off (null). */
export function setRate(job: NativeJob, percent: number | null): void {
  const b = load()
  const info = new Uint32Array(rateControlWords(percent))
  if (!b.SetInformationJobObject(job.handle, JobObjectCpuRateControlInformation, info, 8)) throw new Win32CallError('SetInformationJobObject(CPU rate)', b.GetLastError())
}

/** The job's rate control as Windows reports it (read only): the flags and CpuRate. */
export function readRate(job: NativeJob): { flags: number; rate: number } {
  const b = load()
  const info = new Uint32Array(2)
  if (!b.QueryInformationJobObject(job.handle, JobObjectCpuRateControlInformation, info, 8, null)) throw new Win32CallError('QueryInformationJobObject(CPU rate)', b.GetLastError())
  return { flags: info[0] ?? 0, rate: info[1] ?? 0 }
}

/** The job's limit flags (read only), to check that KILL_ON_JOB_CLOSE is not set. */
export function readLimitFlags(job: NativeJob): number {
  const b = load()
  const info = new Uint32Array(EXTENDED_LIMIT_DWORDS)
  if (!b.QueryInformationJobObject(job.handle, JobObjectExtendedLimitInformation, info, info.byteLength, null)) throw new Win32CallError('QueryInformationJobObject(limits)', b.GetLastError())
  return info[LIMIT_FLAGS_INDEX] ?? 0
}

export type NativeAssign = { ok: true; already: boolean } | { ok: false; step: 'open' | 'assign'; code: number }

/**
 * Put one process into the job. `already` when it is in this job already (a child that joined by itself).
 * Never raises for an expected refusal: the step and the Win32 error come back so the caller can say why.
 */
export function assignProcess(job: NativeJob, pid: number): NativeAssign {
  if (!Number.isInteger(pid) || pid <= 4) throw new Error(`cpulimit: refusing to touch PID ${pid}`)
  const b = load()
  const p = b.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
  if (!p) return { ok: false, step: 'open', code: b.GetLastError() }
  try {
    const inJob = new Int32Array(1)
    if (b.IsProcessInJob(p, job.handle, inJob) && inJob[0] !== 0) return { ok: true, already: true }
    if (!b.AssignProcessToJobObject(job.handle, p)) return { ok: false, step: 'assign', code: b.GetLastError() }
    return { ok: true, already: false }
  } finally {
    b.CloseHandle(p)
  }
}

/** True when the process is in this job (read only). Null when it can not be opened (gone, or more rights). */
export function processInJob(job: NativeJob, pid: number): boolean | null {
  if (!Number.isInteger(pid) || pid <= 4) return null
  const b = load()
  const p = b.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
  if (!p) return null
  try {
    const inJob = new Int32Array(1)
    if (!b.IsProcessInJob(p, job.handle, inJob)) return null
    return inJob[0] !== 0
  } finally {
    b.CloseHandle(p)
  }
}

/** Close this process's handle to the job. The caller turns the cap off first (see the file comment). */
export function closeJob(job: NativeJob): void {
  const b = load()
  if (!b.CloseHandle(job.handle)) throw new Win32CallError('CloseHandle(job)', b.GetLastError())
}

/**
 * Copy the job handle into another process (the guard) and return the handle value there, as a decimal
 * string. The copy keeps the job's full access, so the guard can turn the cap off.
 */
export function duplicateJobInto(job: NativeJob, targetPid: number): string {
  const b = load()
  const target = b.OpenProcess(PROCESS_DUP_HANDLE, 0, targetPid)
  if (!target) throw new Win32CallError(`OpenProcess(${targetPid}) for the guard`, b.GetLastError())
  try {
    const out: unknown[] = [null]
    if (!b.DuplicateHandle(b.GetCurrentProcess(), job.handle, target, out, 0, 0, DUPLICATE_SAME_ACCESS)) throw new Win32CallError('DuplicateHandle(job -> guard)', b.GetLastError())
    return koffi.address(out[0]).toString()
  } finally {
    b.CloseHandle(target)
  }
}
