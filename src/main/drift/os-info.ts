/**
 * drift: the Windows build ("26100.2605": CurrentBuild and UBR, which a cumulative update raises) and when
 * Windows last started. Read-only: reg.exe query with an argument list, never a shell.
 */
import os from 'node:os'
import { ExecError, runFile } from '../exec'

const KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'

/** The data of one value in reg.exe's answer ("    UBR    REG_DWORD    0x27a3"); null when it is not there. */
export function regValue(stdout: string, name: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^\s+(\S+)\s+(REG_\w+)\s+(.*)$/.exec(line)
    if (m && m[1]?.toLowerCase() === name.toLowerCase()) return (m[3] ?? '').trim()
  }
  return null
}

/** "26100.2605" from the two values; null when CurrentBuild is missing or not a number. */
export function buildText(currentBuild: string | null, ubr: string | null): string | null {
  if (currentBuild === null || !/^\d{4,6}$/.test(currentBuild)) return null
  if (ubr === null) return currentBuild
  const n = /^0x[0-9a-f]+$/i.test(ubr) ? parseInt(ubr, 16) : /^\d+$/.test(ubr) ? Number(ubr) : NaN
  return Number.isFinite(n) ? `${currentBuild}.${n}` : currentBuild
}

export async function readOsInfo(): Promise<{ build: string | null; bootAt: string | null }> {
  const build = await runFile('reg.exe', ['query', KEY, '/v', 'CurrentBuild'], 10000)
  // UBR is missing on very old builds: reg.exe exits 1 then, and the build alone is used.
  const ubr = await runFile('reg.exe', ['query', KEY, '/v', 'UBR'], 10000).then(
    (r) => regValue(r.stdout, 'UBR'),
    (err: unknown) => {
      if (err instanceof ExecError && err.exitCode === 1) return null
      throw err
    }
  )
  return { build: buildText(regValue(build.stdout, 'CurrentBuild'), ubr), bootAt: new Date(Date.now() - os.uptime() * 1000).toISOString() }
}
