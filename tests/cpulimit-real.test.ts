/**
 * cpulimit: the real job object and guard on this PC, against a throwaway busy Node process this test starts
 * (nothing else is touched). Opt-in: set VIZOR_REAL_JOBS=1 on Windows. Shows that the guard turns the cap off
 * when the pipe to Vizor breaks, and that no job is made with KILL_ON_JOB_CLOSE.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { PowerShellGuard } from '../src/main/cpulimit/guard'
import { JobPool } from '../src/main/cpulimit/jobs'
import { nativeJobOps } from '../src/main/cpulimit/real'
import { readLimitFlags, readRate, createCappedJob, assignProcess, setRate, closeJob } from '../src/main/cpulimit/native'
import { snapshotProcesses } from '../src/main/native/win32'

it.skipIf(process.platform !== 'win32' || process.env['VIZOR_REAL_JOBS'] !== '1')('real: guard holds, pool caps, release lifts; guard lifts when the pipe breaks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-cpulimit-real-'))
  const logPath = path.join(dir, 'guard.log')
  const victim = spawn(process.execPath, ['-e', 'setInterval(()=>{let x=0;for(let i=0;i<1e6;i++)x+=i},10)'], { stdio: 'ignore' })
  const vpid = victim.pid ?? 0
  const lines: string[] = []
  const guard = new PowerShellGuard({ logPath, nameOf: (pid) => snapshotProcesses().find((p) => p.pid === pid)?.name.toLowerCase() ?? null, log: (l) => lines.push(l) })
  try {
    let lost = ''
    guard.onLost((w) => (lost = w))
    await guard.start()
    expect(guard.pid()).toBeGreaterThan(4)
    const pool = new JobPool(nativeJobOps, guard)
    expect(await pool.assign('node.exe', 15, vpid)).toEqual({ ok: true, route: 'app', already: false })
    expect(pool.contains('node.exe', vpid)).toBe(true)
    expect(await pool.release('node.exe')).toEqual([])
    // crash path: a job the guard holds, then the pipe breaks without lifting
    const job = createCappedJob(10)
    expect(readLimitFlags(job) & 0x2000).toBe(0)
    expect(readLimitFlags(job) & 0x800).toBe(0x800)
    await guard.hold(job)
    expect(assignProcess(job, vpid)).toEqual({ ok: true, already: false })
    expect(readRate(job)).toEqual({ flags: 5, rate: 1000 })
    ;(guard as unknown as { sock: { destroy(): void } }).sock.destroy() // as if Vizor died
    for (let i = 0; i < 50 && !fs.existsSync(logPath); i++) await new Promise((r) => setTimeout(r, 200))
    expect(fs.readFileSync(logPath, 'utf8')).toMatch(/lifted 1 failed 0/)
    expect(lost).toBe('the guard process stopped')
    expect(readRate(job).flags).toBe(0)
    expect(victim.exitCode).toBeNull() // never ended
    setRate(job, null)
    closeJob(job)
  } finally {
    victim.kill()
    await guard.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}, 60000)
