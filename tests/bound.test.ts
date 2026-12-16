/**
 * bound: the CPU-/GPU-limited classification (hysteresis, cap detection, missing data), the stutter
 * score and its comparison with the last sessions, the per-session run and recap part, the live
 * tracker, the session collector, PresentMon's GPUBusy/CPUBusy columns and the overlay row.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BOUND_DWELL_MS,
  BoundSmoother,
  boundBadgeOn,
  boundWindow,
  classifyBound,
  commonCapNear,
  compareStutter,
  lastWindow,
  StutterCounter,
  stutterScore,
  syntheticBoundFrames,
  type BoundFrame,
  type BoundWindow
} from '../src/shared/bound'
import { BOUND_STRIP_MAX, BoundRun, boundShares, boundVerdict, buildBoundRecap, recapBoundSchema, stripOf, type RecapBound } from '../src/shared/bound-recap'
import { BoundTracker } from '../src/main/overlay/bound-tracker'
import { BoundCollector, framesWithBound } from '../src/main/recap/bound-collector'
import { PresentMonParser } from '../src/main/overlay/presentmon'
import { helperMessageSchema, type FpsFrameStream } from '../src/main/helper/protocol'
import { boundRow } from '../src/renderer/src/overlay-bound'
import { i18nFor } from '../src/shared/i18n'
import { RecapService } from '../src/main/recap/service'
import { emptyApplied, type SessionRecord } from '../src/shared/sessions'
import { recapFileSchema } from '../src/shared/recap'

const t = i18nFor('en').t

/** n frames of `ms` with the GPU busy `gpu` of each and the CPU busy `cpu` of each (shares). */
function frames(n: number, ms: number, gpu: number | null, cpu: number | null = null, jitter = 0): BoundFrame[] {
  return Array.from({ length: n }, (_, i) => {
    const m = ms + (jitter === 0 ? 0 : (i % 2 === 0 ? jitter : -jitter))
    return { ms: m, gpuBusyMs: gpu === null ? null : m * gpu, cpuBusyMs: cpu === null ? null : m * cpu }
  })
}

const win = (o: Partial<BoundWindow>): BoundWindow => ({ frames: 200, ms: 2000, gpuShare: 0.5, cpuShare: null, fps: 137, cv: 0.15, ...o })

describe('the window readings', () => {
  it('sums GPU busy over frame time and caps a GPU busy longer than its frame', () => {
    const w = boundWindow([...frames(100, 10, 0.5), ...frames(100, 10, 1.4)])
    expect(w?.gpuShare).toBeCloseTo(0.75)
    expect(w?.fps).toBeCloseTo(100)
    expect(w?.cpuShare).toBeNull()
  })

  it('gives nothing for too few frames, too little time, or too few GPU busy values: never a guess', () => {
    expect(boundWindow(frames(9, 10, 0.9))).toBeNull()
    expect(boundWindow(frames(40, 10, 0.9))).toBeNull() // 400 ms of frame time
    expect(boundWindow([...frames(60, 10, null), ...frames(59, 10, 0.95)])).toBeNull()
    expect(boundWindow(frames(200, 10, null, 0.5))).toBeNull()
  })

  it('a NA GPU busy value is left out, not counted as zero', () => {
    const w = boundWindow([...frames(100, 10, 0.95), ...frames(20, 10, null)])
    expect(w?.gpuShare).toBeCloseTo(0.95)
  })

  it('the CPU share needs as many values as the GPU share', () => {
    expect(boundWindow(frames(100, 10, 0.5, 0.9))?.cpuShare).toBeCloseTo(0.9)
    expect(boundWindow([...frames(30, 10, 0.5, 0.9), ...frames(70, 10, 0.5, null)])?.cpuShare).toBeNull()
  })

  it('lastWindow keeps the frames covering the window, the edge frame included', () => {
    const f = frames(300, 10, 0.5)
    expect(lastWindow(f, 2000)).toHaveLength(200)
    expect(lastWindow(f.slice(0, 50), 2000)).toHaveLength(50)
  })
})

describe('classification', () => {
  it('GPU busy almost the whole frame is GPU-limited', () => {
    expect(classifyBound(win({ gpuShare: 0.95 }))).toBe('gpu')
    expect(classifyBound(win({ gpuShare: 0.9 }))).toBe('gpu')
  })

  it('a GPU that idles with jittery frames is CPU-limited', () => {
    expect(classifyBound(win({ gpuShare: 0.5, cv: 0.15, fps: 137 }))).toBe('cpu')
    expect(classifyBound(win({ gpuShare: 0.6, cpuShare: 0.95 }))).toBe('cpu')
  })

  it('in between is balanced', () => {
    expect(classifyBound(win({ gpuShare: 0.8 }))).toBe('balanced')
  })

  it('a cap: flat frame times at a common rate, extremely flat at any rate, or the CPU waiting too', () => {
    expect(classifyBound(win({ gpuShare: 0.5, cv: 0.05, fps: 143.5 }))).toBe('cap')
    expect(classifyBound(win({ gpuShare: 0.5, cv: 0.05, fps: 130 }))).toBe('cpu')
    expect(classifyBound(win({ gpuShare: 0.5, cv: 0.02, fps: 237 }))).toBe('cap')
    expect(classifyBound(win({ gpuShare: 0.4, cpuShare: 0.4, cv: 0.2, fps: 60 }))).toBe('cap')
    expect(commonCapNear(59.5)).toBe(60)
    expect(commonCapNear(70)).toBeNull()
  })

  it('a busy GPU is GPU-limited even at a flat common rate', () => {
    expect(classifyBound(win({ gpuShare: 0.96, cv: 0.01, fps: 60 }))).toBe('gpu')
  })

  it('hysteresis: each state is left only past its own exit threshold', () => {
    expect(classifyBound(win({ gpuShare: 0.87 }), null)).toBe('balanced')
    expect(classifyBound(win({ gpuShare: 0.87 }), 'gpu')).toBe('gpu')
    expect(classifyBound(win({ gpuShare: 0.84 }), 'gpu')).toBe('balanced')
    expect(classifyBound(win({ gpuShare: 0.78 }), 'balanced')).toBe('balanced')
    expect(classifyBound(win({ gpuShare: 0.78 }), 'cpu')).toBe('cpu')
    expect(classifyBound(win({ gpuShare: 0.82 }), 'cpu')).toBe('balanced')
  })
})

describe('smoothing', () => {
  it('the first reading is shown at once; a short change does not flicker the badge; a lasting one does', () => {
    const s = new BoundSmoother()
    expect(s.update(win({ gpuShare: 0.95 }), 0)?.state).toBe('gpu')
    expect(s.update(win({ gpuShare: 0.5 }), 1000)?.state).toBe('gpu')
    expect(s.update(win({ gpuShare: 0.95 }), 2000)?.state).toBe('gpu')
    expect(s.update(win({ gpuShare: 0.5 }), 3000)?.state).toBe('gpu')
    expect(s.update(win({ gpuShare: 0.5 }), 3000 + BOUND_DWELL_MS - 1)?.state).toBe('gpu')
    expect(s.update(win({ gpuShare: 0.5 }), 3000 + BOUND_DWELL_MS)?.state).toBe('cpu')
  })

  it('a different candidate restarts the wait', () => {
    const s = new BoundSmoother()
    s.update(win({ gpuShare: 0.95 }), 0)
    s.update(win({ gpuShare: 0.5 }), 1000) // cpu candidate
    s.update(win({ gpuShare: 0.8 }), 2000) // balanced candidate
    expect(s.update(win({ gpuShare: 0.8 }), 3000)?.state).toBe('gpu')
    expect(s.update(win({ gpuShare: 0.8 }), 3500)?.state).toBe('balanced')
  })

  it('no data clears the state', () => {
    const s = new BoundSmoother()
    s.update(win({ gpuShare: 0.95 }), 0)
    expect(s.update(null, 500)).toBeNull()
    expect(s.update(win({ gpuShare: 0.5 }), 1000)?.state).toBe('cpu')
  })

  it('the badge is on by choice, else only in Advanced', () => {
    expect(boundBadgeOn(undefined, false)).toBe(false)
    expect(boundBadgeOn(undefined, true)).toBe(true)
    expect(boundBadgeOn(true, false)).toBe(true)
    expect(boundBadgeOn(false, true)).toBe(false)
  })
})

describe('stutter score', () => {
  it('counts frames over twice the running median and at least 4 ms more', () => {
    const c = new StutterCounter()
    for (let i = 0; i < 500; i++) c.add(i % 100 === 50 ? 40 : 10)
    expect(c.stutters).toBe(5)
    const fast = new StutterCounter()
    for (let i = 0; i < 500; i++) fast.add(i % 100 === 50 ? 4.5 : 2) // 2.25x, but only 2.5 ms longer
    expect(fast.stutters).toBe(0)
  })

  it('nothing is counted before the median has a history', () => {
    const c = new StutterCounter()
    c.add(10)
    c.add(100)
    expect(c.stutters).toBe(0)
  })

  it('needs a minute and 1000 frames, and a 1% low', () => {
    expect(stutterScore({ frames: 999, totalMs: 120_000, stutters: 0, avgFps: 100, low1Fps: 90 })).toEqual({ missing: 'too-short' })
    expect(stutterScore({ frames: 5000, totalMs: 59_000, stutters: 0, avgFps: 100, low1Fps: 90 })).toEqual({ missing: 'too-short' })
    expect(stutterScore({ frames: 6000, totalMs: 60_000, stutters: 0, avgFps: 100, low1Fps: null })).toEqual({ missing: 'no-lows' })
  })

  it('100 for a smooth session; stutters and a low 1% low cost points', () => {
    const score = (stutters: number, low1: number): number => {
      const r = stutterScore({ frames: 6000, totalMs: 60_000, stutters, avgFps: 100, low1Fps: low1 })
      if (!('score' in r)) throw new Error('no score')
      return r.score.score
    }
    expect(score(0, 95)).toBe(100)
    expect(score(5, 95)).toBe(85) // 5 per minute x 3
    expect(score(100, 95)).toBe(40) // capped at 60
    expect(score(0, 60)).toBe(80) // (0.9 - 0.6) / 0.6 x 40 = 20
    expect(score(0, 10)).toBe(60) // capped at 40
    expect(score(100, 10)).toBe(0)
  })

  it('compares with at most the last 10 sessions; ties are not smoother', () => {
    expect(compareStutter(80, [])).toEqual({ smootherThan: 0, of: 0 })
    expect(compareStutter(80, [70, 80, 90])).toEqual({ smootherThan: 1, of: 3 })
    const twelve = [0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 90, 90]
    expect(compareStutter(80, twelve)).toEqual({ smootherThan: 8, of: 10 })
  })
})

describe('a session run and its recap part', () => {
  const feed = (run: BoundRun, f: BoundFrame[]): void => f.forEach((x) => run.add(x))

  it('one state per second of frame time, smoothed, then seconds, strip and verdict', () => {
    const run = new BoundRun()
    feed(run, frames(9000, 10, 0.96, 0.5, 1)) // 90 s GPU-limited
    feed(run, frames(3000, 10, 0.5, 0.95, 1)) // 30 s CPU-limited
    const b = buildBoundRecap(run.data(), { avgFps: 100, low1Fps: 85 }, [])
    expect(b.gpuBusy).toBe('yes')
    expect(b.seconds.gpu + b.seconds.cpu + b.seconds.none + b.seconds.balanced + b.seconds.cap).toBe(120)
    expect(b.seconds.gpu).toBeGreaterThanOrEqual(89)
    expect(b.seconds.cpu).toBeGreaterThanOrEqual(27)
    expect(b.strip).toMatch(/^g+c+$/)
    expect(boundVerdict(b)).toBe('mostly-gpu')
    expect(b.stutter?.score).toBe(97) // no stutters; 1% low at 85% costs 40 x 0.05 / 0.6
    expect(b.compare).toEqual({ smootherThan: 0, of: 0, scores: [] })
    expect(recapBoundSchema.parse(b)).toEqual(b)
  })

  it('a long freeze covers several seconds', () => {
    const run = new BoundRun()
    feed(run, frames(300, 10, 0.96))
    run.add({ ms: 3000, gpuBusyMs: 100 })
    const secs = run.data().runs.reduce((a, [, n]) => a + n, 0)
    expect(secs).toBe(6)
  })

  it('frames without a GPU busy value: no state, verdict says so', () => {
    const run = new BoundRun()
    feed(run, frames(6000, 10, null))
    const b = buildBoundRecap(run.data(), { avgFps: 100, low1Fps: 90 }, [])
    expect(b.gpuBusy).toBe('no')
    expect(b.seconds.none).toBe(60)
    expect(boundVerdict(b)).toBe('no-gpu-busy')
    expect(b.stutter).not.toBeNull() // the stutter score needs only frame times
  })

  it('no run: no frames, no score', () => {
    const b = buildBoundRecap(null, null, [])
    expect(b).toMatchObject({ gpuBusy: 'no-frames', stutter: null, stutterMissing: 'no-frames', compare: null })
    expect(boundVerdict(b)).toBe('no-frames')
  })

  it('too short for a verdict or a score', () => {
    const run = new BoundRun()
    feed(run, frames(3000, 10, 0.96))
    const b = buildBoundRecap(run.data(), { avgFps: 100, low1Fps: 90 }, [])
    expect(boundVerdict(b)).toBe('too-short')
    expect(b.stutterMissing).toBe('too-short')
  })

  it('mixed when no state covers 60%', () => {
    const b: RecapBound = { v: 1, gpuBusy: 'yes', seconds: { cpu: 50, gpu: 50, balanced: 0, cap: 0, none: 0 }, strip: 'cg', stutter: null, stutterMissing: 'too-short', compare: null }
    expect(boundVerdict(b)).toBe('mixed')
    expect(boundVerdict({ ...b, seconds: { ...b.seconds, cap: 300 } })).toBe('mostly-cap')
    expect(boundVerdict({ ...b, seconds: { ...b.seconds, cpu: 200 } })).toBe('mostly-cpu')
  })

  it('compares with the previous recaps that have a score, fewer than 10 too', () => {
    const run = new BoundRun()
    feed(run, frames(9000, 10, 0.96))
    const prev = (score: number): RecapBound => ({ v: 1, gpuBusy: 'yes', seconds: { cpu: 0, gpu: 60, balanced: 0, cap: 0, none: 0 }, strip: 'g', stutter: { score, perMin: 0, lowRatio: 1, stutters: 0, minutes: 1 }, stutterMissing: null, compare: null })
    const b = buildBoundRecap(run.data(), { avgFps: 100, low1Fps: 70 }, [prev(50), undefined, prev(99), prev(60)])
    expect(b.stutter?.score).toBe(87)
    expect(b.compare).toEqual({ smootherThan: 2, of: 3, scores: [50, 99, 60] })
  })

  it('the shares always add up to 100', () => {
    const b: RecapBound = { v: 1, gpuBusy: 'yes', seconds: { cpu: 1, gpu: 1, balanced: 1, cap: 0, none: 5 }, strip: '', stutter: null, stutterMissing: null, compare: null }
    const s = boundShares(b)
    expect(s).not.toBeNull()
    expect((s?.cpu ?? 0) + (s?.gpu ?? 0) + (s?.balanced ?? 0) + (s?.cap ?? 0)).toBe(100)
    expect(boundShares({ ...b, seconds: { cpu: 0, gpu: 0, balanced: 0, cap: 0, none: 9 } })).toBeNull()
  })
})

describe('the strip', () => {
  it('one letter per second up to the limit', () => {
    expect(stripOf([['g', 3], ['c', 2]])).toBe('gggcc')
    expect(stripOf([])).toBe('')
  })

  it('longer sessions are bucketed to at most 120, each its most common state', () => {
    const s = stripOf([['g', 3600], ['c', 1200], ['-', 2400]])
    expect(s).toHaveLength(BOUND_STRIP_MAX)
    expect(s).toBe('g'.repeat(60) + 'c'.repeat(20) + '-'.repeat(40))
  })

  it('a reading beats "no reading" on a tie', () => {
    expect(stripOf([['-', 1], ['c', 1]], 1)).toBe('c')
  })
})

describe('the live tracker', () => {
  const stream = (n: number, gpu: number | null | undefined, ms = 10): FpsFrameStream => ({
    pid: 7,
    swapChain: '0x1',
    frametimesMs: Array<number>(n).fill(ms),
    ...(gpu === undefined ? {} : { gpuBusyMs: Array<number | null>(n).fill(gpu === null ? null : gpu * ms) })
  })

  it('collecting, then the state; another process shows nothing', () => {
    const tr = new BoundTracker()
    expect(tr.live(7, 0)).toEqual({ status: 'collecting' })
    tr.add([stream(150, 0.97)], 1000)
    expect(tr.live(7, 1000)).toMatchObject({ status: 'ok', view: { state: 'gpu' } })
    expect(tr.live(8, 1000)).toEqual({ status: 'collecting' })
  })

  it('no GPU busy column: unsupported, noticed once per capture', () => {
    const tr = new BoundTracker()
    tr.add([stream(150, undefined)], 1000)
    expect(tr.live(7, 1000)).toEqual({ status: 'unsupported' })
    expect(tr.takeUnsupportedNotice()).toBe(true)
    tr.add([stream(150, undefined)], 2000)
    expect(tr.takeUnsupportedNotice()).toBe(false)
    tr.reset()
    tr.add([stream(150, undefined)], 3000)
    expect(tr.takeUnsupportedNotice()).toBe(true)
  })

  it('busy times that do not match the frames raise', () => {
    const tr = new BoundTracker()
    expect(() => tr.add([{ pid: 7, swapChain: '0x1', frametimesMs: [10, 10], gpuBusyMs: [5] }], 0)).toThrow(/GPU busy/)
  })

  it('stale frames are dropped', () => {
    const tr = new BoundTracker()
    tr.add([stream(150, 0.97)], 1000)
    tr.add([], 10_000)
    expect(tr.live(7, 10_000)).toEqual({ status: 'collecting' })
  })

  it('the safe-mode frames cycle through GPU-limited, CPU-limited and capped', () => {
    const tr = new BoundTracker()
    const seen = new Set<string>()
    for (let tick = 0; tick < 60; tick++) {
      const f = syntheticBoundFrames(tick)
      tr.add([{ pid: 1, swapChain: 'f', frametimesMs: f.map((x) => x.ms), gpuBusyMs: f.map((x) => x.gpuBusyMs), cpuBusyMs: f.map((x) => x.cpuBusyMs ?? null) }], tick * 1000)
      const l = tr.live(1, tick * 1000)
      if (l.status === 'ok') seen.add(l.view.state)
    }
    expect([...seen].sort()).toEqual(['cap', 'cpu', 'gpu'])
  })
})

describe('the session collector', () => {
  it('listens after the frame hooks and parks the busiest swap chain for the recap', () => {
    const calls: string[] = []
    const inner = {
      begin: (exe: string) => calls.push(`begin ${exe}`),
      onFrames: (exe: string) => calls.push(`frames ${exe}`),
      take: (exe: string) => {
        calls.push(`take ${exe}`)
        return null
      }
    }
    const c = new BoundCollector()
    const hooks = framesWithBound(inner, c)
    hooks.begin('Game.exe')
    // The controller passes the helper's streams (FpsFrameStream), busy times included.
    const streams: FpsFrameStream[] = [
      { pid: 1, swapChain: 'a', frametimesMs: [10, 10, 10], gpuBusyMs: [9, 9, 9] },
      { pid: 1, swapChain: 'b', frametimesMs: [10], gpuBusyMs: [9] }
    ]
    hooks.onFrames('Game.exe', streams)
    expect(c.take('game.exe')).toBeNull() // still running
    expect(hooks.take('Game.exe')).toBeNull()
    expect(calls).toEqual(['begin Game.exe', 'frames Game.exe', 'take Game.exe'])
    expect(c.take('GAME.EXE')?.frames).toBe(3)
    expect(c.take('Game.exe')).toBeNull() // once
  })

  it('frames of a game that was not begun are ignored', () => {
    const c = new BoundCollector()
    c.onFrames('x.exe', [{ pid: 1, swapChain: 'a', frametimesMs: [10] }])
    c.end('x.exe')
    expect(c.take('x.exe')).toBeNull()
  })
})

describe('PresentMon busy columns', () => {
  const HEADER =
    'Application,ProcessID,SwapChainAddress,PresentRuntime,SyncInterval,PresentFlags,AllowsTearing,PresentMode,FrameType,CPUStartTime,FrameTime,CPUBusy,CPUWait,GPULatency,GPUTime,GPUBusy,GPUWait,VideoBusy,DisplayLatency,DisplayedTime'
  it('reads GPUBusy and CPUBusy of 2.6.0 --v2_metrics; NA is null', () => {
    const p = new PresentMonParser()
    p.feedRow(HEADER)
    expect(p.hasGpuBusy()).toBe(true)
    expect(p.hasCpuBusy()).toBe(true)
    expect(p.feedRow('g.exe,1,0xA,DXGI,0,0,1,Hardware: Independent Flip,Application,1.5,16.6,4.1,12.5,5,10,15.9,0.7,0,20,16.7')).toMatchObject({ gpuBusyMs: 15.9, cpuBusyMs: 4.1 })
    expect(p.feedRow('g.exe,1,0xA,DXGI,0,0,1,Hardware: Independent Flip,Application,1.5,16.6,NA,12.5,5,10,NA,0.7,0,20,16.7')).toMatchObject({ gpuBusyMs: null, cpuBusyMs: null })
  })

  it('1.x msGPUActive counts as GPU busy; a header without it has no busy fields', () => {
    const p = new PresentMonParser()
    p.feedRow('Application,ProcessID,SwapChainAddress,Runtime,msBetweenPresents,msGPUActive')
    expect(p.feedRow('g.exe,1,0xA,DXGI,10,8')).toMatchObject({ gpuBusyMs: 8 })
    const q = new PresentMonParser()
    q.feedRow('Application,ProcessID,SwapChainAddress,Runtime,msBetweenPresents')
    expect(q.hasGpuBusy()).toBe(false)
    expect(q.feedRow('g.exe,1,0xA,DXGI,10')).not.toHaveProperty('gpuBusyMs')
  })

  it('the protocol refuses busy times that do not cover the frames', () => {
    const msg = (gpuBusyMs: Array<number | null>) => ({ kind: 'event', event: { type: 'fps.frames', streams: [{ pid: 4, swapChain: '0x1', frametimesMs: [10, 10], gpuBusyMs }] } })
    expect(helperMessageSchema.safeParse(msg([5, null])).success).toBe(true)
    expect(helperMessageSchema.safeParse(msg([5])).success).toBe(false)
  })
})

describe('the overlay row', () => {
  it('nothing while off, before FPS, while collecting, or without GPU busy time', () => {
    expect(boundRow(undefined, t)).toBeNull()
    expect(boundRow(null, t)).toBeNull()
    expect(boundRow({ status: 'collecting' }, t)).toBeNull()
    expect(boundRow({ status: 'unsupported' }, t)).toBeNull()
  })

  it('the state in plain words, CPU-limited in the warning colour', () => {
    const view = { gpuShare: 0.5, cpuShare: null, fps: 140, frames: 280 }
    expect(boundRow({ status: 'ok', view: { ...view, state: 'cpu' } }, t)).toEqual({ k: 'Limit', v: 'CPU-limited', why: false, title: t('bound.explain.cpu'), tone: 'warn' })
    expect(boundRow({ status: 'ok', view: { ...view, state: 'cap' } }, t)?.v).toBe('FPS cap')
    expect(boundRow({ status: 'ok', view: { ...view, state: 'gpu' } }, t)?.tone).toBeUndefined()
  })
})

describe('the recap service keeps the part', () => {
  let dir = ''
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-bound-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  const rec = (id: string, day: number): SessionRecord =>
  ({
    id,
    gameId: 'g1',
    gameName: 'Game',
    exe: 'game.exe',
    startedAt: new Date(Date.UTC(2026, 0, 1 + day, 10)).toISOString(),
    endedAt: new Date(Date.UTC(2026, 0, 1 + day, 11)).toISOString(),
    durationMs: 3_600_000,
    applied: emptyApplied(),
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: { frames: 360_000, avgFps: 100, low1Fps: 85, low01Fps: 60, spikes: 0, maxFrametimeMs: 30, avgCpuLoad: null, avgGpuLoad: null }
  }) as SessionRecord

  it('builds it from the collector by exe and compares with the earlier recaps of the game', () => {
    const c = new BoundCollector()
    const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => 0, history: () => [], emit: () => {}, notify: () => {}, log: () => {}, bound: c })
    const play = (stutterEvery: number): void => {
      c.begin('Game.exe')
      const f: number[] = []
      for (let i = 0; i < 9000; i++) f.push(i % stutterEvery === 5 ? 40 : 10)
      c.onFrames('Game.exe', [{ pid: 1, swapChain: 'a', frametimesMs: f, gpuBusyMs: f.map((ms) => ms * 0.96) }])
      c.end('Game.exe')
    }
    play(900)
    const first = svc.sessionFinished(rec('s1', 0), false)
    expect(first.bound?.compare).toEqual({ smootherThan: 0, of: 0, scores: [] })
    play(100)
    const second = svc.sessionFinished(rec('s2', 1), false)
    expect(second.bound?.stutter?.score).toBeLessThan(first.bound?.stutter?.score ?? 0)
    expect(second.bound?.compare).toMatchObject({ smootherThan: 0, of: 1 })
    const saved = recapFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, 'recap.json'), 'utf8')))
    expect(saved.games['g1']?.[1]?.bound?.gpuBusy).toBe('yes')
  })

  it('without frames the recap says so', () => {
    const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => 0, history: () => [], emit: () => {}, notify: () => {}, log: () => {}, bound: new BoundCollector() })
    expect(svc.sessionFinished(rec('s1', 0), false).bound?.gpuBusy).toBe('no-frames')
  })
})
