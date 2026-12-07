import { describe, expect, it } from 'vitest'
import { baselineSample, computeSelfUsage, pruneSamples, type SelfSample } from '../src/shared/self-usage'
import { SelfUsageMeter, type MetricLike } from '../src/main/self-usage'

const sample = (at: number, procs: [number, number, number, number][]): SelfSample => ({ at, procs: procs.map(([pid, created, cpuSec, wsKB]) => ({ pid, created, cpuSec, wsKB })) })

describe('self usage (light)', () => {
  it('adds the working sets and has no CPU figure without an earlier sample', () => {
    const u = computeSelfUsage(null, sample(1000, [[1, 0, 5, 102400], [2, 0, 1, 51200]]), 4)
    expect(u).toEqual({ memoryMB: 150, cpuPct: null, windowSec: 0, processes: 2 })
  })

  it('measures CPU as a share of all cores over the window', () => {
    const base = sample(0, [[1, 0, 10, 1024], [2, 0, 2, 1024]])
    const now = sample(60_000, [[1, 0, 16, 1024], [2, 0, 2.6, 1024]])
    // 6.6 CPU seconds in 60 s on 2 cores = 5.5 %
    expect(computeSelfUsage(base, now, 2).cpuPct).toBe(5.5)
    expect(computeSelfUsage(base, now, 2).windowSec).toBe(60)
  })

  it('does not take a reused PID for the process before it', () => {
    const base = sample(0, [[7, 100, 50, 1024]])
    const now = sample(10_000, [[7, 200, 1, 1024]])
    // the new process 7 used 1 s from its start, not 1 - 50
    expect(computeSelfUsage(base, now, 1).cpuPct).toBe(10)
  })

  it('measures from the newest sample at least a minute old and keeps only what it still needs', () => {
    const h = [sample(0, []), sample(30_000, []), sample(50_000, []), sample(100_000, [])]
    expect(baselineSample(h, 115_000)?.at).toBe(50_000)
    expect(baselineSample(h, 40_000)?.at).toBe(0)
    expect(baselineSample([], 1)).toBeNull()
    expect(pruneSamples(h, 115_000).map((s) => s.at)).toEqual([50_000, 100_000])
  })

  it('the meter samples only when read, from app.getAppMetrics-shaped data', () => {
    let now = 0
    let cpu = 1
    const metrics = (): MetricLike[] => [{ pid: 1, creationTime: 5, cpu: { cumulativeCPUUsage: cpu }, memory: { workingSetSize: 204800 } }]
    const meter = new SelfUsageMeter({ metrics, now: () => now, cores: 1 })
    expect(meter.read()).toEqual({ memoryMB: 200, cpuPct: null, windowSec: 0, processes: 1 })
    now = 20_000
    cpu = 3
    expect(meter.read().cpuPct).toBe(10)
  })

  it('says so when Electron gives no CPU time', () => {
    const meter = new SelfUsageMeter({ metrics: () => [{ pid: 1, creationTime: 0, cpu: {}, memory: { workingSetSize: 1 } }], now: () => 0, cores: 1 })
    expect(() => meter.read()).toThrow(/cumulativeCPUUsage/)
  })
})
