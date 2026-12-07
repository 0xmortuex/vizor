/**
 * cpulimit: a made-up running game for safe mode (VIZOR_CPULIMIT_DEMO=1), so the card's per-program state
 * can be seen and screenshotted. Only the in-memory jobs are used: nothing on the PC changes.
 */
import type { PlanProcess } from '../../shared/cpulimit'
import { MemoryJobOps } from './jobs'

export const DEMO_GAME = { id: 'cpulimit-demo', name: 'Demo Game', exe: 'DemoGame.exe' }

export const DEMO_PROCESSES: PlanProcess[] = [
  { pid: 1000, ppid: 900, name: 'explorer.exe' },
  { pid: 1100, ppid: 1000, name: 'chrome.exe' },
  { pid: 1101, ppid: 1100, name: 'chrome.exe' },
  { pid: 1102, ppid: 1100, name: 'chrome.exe' },
  { pid: 1103, ppid: 1100, name: 'chrome.exe' },
  { pid: 1200, ppid: 1000, name: 'msedge.exe' },
  { pid: 1300, ppid: 1000, name: 'Discord.exe' },
  { pid: 1400, ppid: 1000, name: 'DemoGame.exe' }
]

/** Jobs in memory with one sandboxed browser process in a job of its own and one Edge process running as administrator. */
export function demoJobOps(): MemoryJobOps {
  const ops = new MemoryJobOps()
  ops.inOtherJob.add(1102)
  ops.noNesting.add(1103)
  ops.openCode.set(1200, 5)
  return ops
}
