/**
 * One echo per call, 1 s timeout: Windows' ICMP API in-process for IPv4 (light), Windows' own ping.exe otherwise.
 * Hosts are validated before they reach the command line.
 */
import { hostSchema } from '../../shared/schemas'
import type { PingSample, PingStats } from '../../shared/types'
import { lookup } from 'node:dns/promises'
import { ExecError, runFile } from '../exec'
import { icmpEchoV4 } from './icmp-win' // light

export type { PingSample, PingStats }

/**
 * Parse ping.exe output for one echo. Language independent: a reply line
 * always carries "TTL=" and a time written as "=12ms" or "<1ms".
 */
export function parsePingOutput(text: string): number | null {
  for (const line of text.split(/\r?\n/)) {
    if (!/TTL=/i.test(line)) continue
    // "ms" in almost every language; Russian and Ukrainian Windows print "мс".
    const m = /[=<]\s*(\d+(?:[.,]\d+)?)\s*(?:ms|мс)/iu.exec(line)
    if (m) return Math.max(0, Number((m[1] as string).replace(',', '.')))
  }
  return null
}

/** Lookup failures ping.exe reports as "could not find host" (exit code 1, a lost sample). */
const LOOKUP_LOST = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'ESERVFAIL', 'ETIMEOUT'])

/**
 * light: on Windows an IPv4 target is pinged in-process (network/icmp-win.ts), the same echo ping.exe sends, so
 * no ping.exe and console host are started every second per target. The name is resolved the way ping.exe does
 * (the system's first address); a name whose first address is IPv6 still goes to ping.exe.
 */
export async function pingOnce(host: string, timeoutMs = 1000): Promise<number | null> {
  const safeHost = hostSchema.parse(host)
  if (process.platform === 'win32') {
    let address: { address: string; family: number }
    try {
      address = await lookup(safeHost)
    } catch (err) {
      if (LOOKUP_LOST.has((err as NodeJS.ErrnoException).code ?? '')) return null
      throw err
    }
    if (address.family === 4) return icmpEchoV4(address.address, timeoutMs)
  }
  return pingExe(safeHost, timeoutMs)
}

async function pingExe(safeHost: string, timeoutMs: number): Promise<number | null> {
  try {
    const { stdout } = await runFile('ping.exe', ['-n', '1', '-w', String(timeoutMs), safeHost], timeoutMs + 4000)
    return parsePingOutput(stdout)
  } catch (err) {
    // ping.exe exits with 1 when the echo is lost: that is a lost sample, not an error.
    if (err instanceof ExecError && err.exitCode === 1) return parsePingOutput(err.stdout)
    throw err
  }
}

export function computeStats(samples: readonly PingSample[]): PingStats {
  const ok = samples.map((s) => s.ms).filter((v): v is number => v !== null)
  const last = samples.length > 0 ? (samples[samples.length - 1] as PingSample).ms : null
  if (samples.length === 0) return { last: null, avg: null, min: null, max: null, jitter: null, lossPercent: 0, count: 0 }
  const lossPercent = ((samples.length - ok.length) / samples.length) * 100
  if (ok.length === 0) return { last, avg: null, min: null, max: null, jitter: null, lossPercent, count: samples.length }
  const avg = ok.reduce((a, b) => a + b, 0) / ok.length
  let jitter: number | null = null
  if (ok.length >= 2) {
    let sum = 0
    for (let i = 1; i < ok.length; i++) sum += Math.abs((ok[i] as number) - (ok[i - 1] as number))
    jitter = sum / (ok.length - 1)
  }
  return { last, avg, min: Math.min(...ok), max: Math.max(...ok), jitter, lossPercent, count: samples.length }
}

/** Keep the newest `max` samples. */
export function pushSample(buffer: PingSample[], sample: PingSample, max: number): PingSample[] {
  const next = [...buffer, sample]
  return next.length > max ? next.slice(next.length - max) : next
}
