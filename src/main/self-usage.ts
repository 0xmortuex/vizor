// light: the Debug line "Vizor uses X MB memory, Y% CPU (last minute)". A sample is taken only when it is asked
// for (no timer); the CPU figure is measured from the kept sample about a minute old.
import { computeSelfUsage, pruneSamples, baselineSample, type SelfSample, type SelfUsage } from '../shared/self-usage'

/** The part of Electron's ProcessMetric this reads. */
export interface MetricLike {
  pid: number
  creationTime: number
  cpu: { cumulativeCPUUsage?: number }
  memory: { workingSetSize: number }
}

export interface SelfUsageDeps {
  metrics: () => MetricLike[]
  now: () => number
  cores: number
}

export class SelfUsageMeter {
  private history: SelfSample[] = []

  constructor(private readonly d: SelfUsageDeps) {}

  read(): SelfUsage {
    const now = this.d.now()
    const procs = this.d.metrics().map((m) => {
      if (m.cpu.cumulativeCPUUsage === undefined) throw new Error('Electron did not report the CPU time of a process (cumulativeCPUUsage).')
      return { pid: m.pid, created: m.creationTime, cpuSec: m.cpu.cumulativeCPUUsage, wsKB: m.memory.workingSetSize }
    })
    const current: SelfSample = { at: now, procs }
    const usage = computeSelfUsage(baselineSample(this.history, now), current, this.d.cores)
    this.history = pruneSamples([...this.history, current], now)
    return usage
  }
}
