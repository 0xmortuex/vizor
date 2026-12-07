/**
 * Recorded-style sessions for the "What slowed you down" tests. Every incident is made by the real lag
 * detective analysis (analyzeSpike over once-a-second readings, as LagTracker does), the throttle summary
 * by the real summarizeThrottle over the Bottleneck coach's samples, and the ping by the real recap ping
 * tracker over monitor rounds. Nothing here writes a verdict by hand.
 */
import { analyzeSpike, buildTimeline, type LagSample, type SpikeEvent } from '../src/shared/lag-engine'
import { lagIncidentSchema, type LagIncident } from '../src/shared/lag'
import { i18nFor } from '../src/shared/i18n'
import { emptyApplied, type SessionRecord, type SessionSummary } from '../src/shared/sessions'
import { summarizeThrottle } from '../src/shared/throttle'
import { throttleSeries, type BnSample } from '../src/shared/bottleneck'
import type { NetqTargetData } from '../src/shared/netq'
import type { RecapPing } from '../src/shared/recap'
import { RecapPingTracker } from '../src/main/recap/ping-tracker'
import { run, T0 } from './lag-fixtures'

const EN = i18nFor('en')
const MIN = 60_000
/** The game started 10 minutes before the lag fixtures' clock (T0). */
export const GAME_START = T0 - 10 * MIN
export const GAME_MINUTES = 30

/** One lag incident, made the way LagTracker.finish makes it. */
export function incidentFrom(samples: readonly LagSample[], ev: SpikeEvent, id: string): LagIncident {
  const a = analyzeSpike(EN, samples, ev)
  const inc: LagIncident = {
    id,
    at: new Date(ev.at).toISOString(),
    kind: ev.kind,
    value: Math.round(ev.value * 10) / 10,
    normal: ev.normal === null ? null : Math.round(ev.normal * 10) / 10,
    seconds: ev.seconds,
    verdict: a.verdict,
    headline: a.headline,
    details: a.details,
    causes: a.causes,
    suspects: a.suspects,
    suggestion: a.suggestion,
    timeline: buildTimeline(samples, ev.at)
  }
  return lagIncidentSchema.parse(inc)
}

export function summary(over: Partial<SessionSummary> = {}): SessionSummary {
  return { frames: 200_000, avgFps: 138, low1Fps: 92, low01Fps: 60, spikes: 4, maxFrametimeMs: 48, avgCpuLoad: 40, avgGpuLoad: 80, ...over }
}

export function session(over: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: 'sess-1',
    gameId: 'cs2',
    gameName: 'Counter-Strike 2',
    exe: 'cs2.exe',
    startedAt: new Date(GAME_START).toISOString(),
    endedAt: new Date(GAME_START + GAME_MINUTES * MIN).toISOString(),
    durationMs: GAME_MINUTES * MIN,
    applied: { ...emptyApplied(), overlay: true },
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: summary(),
    ...over
  }
}

const DROP_AT = 40

/** CPU hog: chrome took 40% of the CPU while FPS fell from 140 to 60 for 8 seconds. */
export function cpuHogIncident(): LagIncident {
  const samples = run(0, 60, (i) =>
    i >= DROP_AT - 1 && i <= DROP_AT + 8
      ? { cpu: 92, cpuMaxCore: 95, fps: 60, frametimeMs: 22, frametimeMedMs: 16.7, procs: [{ name: 'chrome', cpu: 40, ioBps: 5000 }, { name: 'discord', cpu: 2, ioBps: 1000 }] }
      : { fps: 140 }
  )
  return incidentFrom(samples, { kind: 'fps-drop', at: T0 + DROP_AT * 1000, value: 60, normal: 140, seconds: 8, fpsLimit: 100 }, 'inc-cpu')
}

/** Network spike: ping jumped from 25 to 180 ms for 20 s while the PC's link was full. */
export function networkIncident(): LagIncident {
  const samples = run(0, 60, (i) => (i >= DROP_AT - 2 && i <= DROP_AT + 2 ? { pingMs: 180, netSat: 96, netBytes: 30_000_000 } : { pingMs: 25 }))
  return incidentFrom(samples, { kind: 'ping', at: T0 + DROP_AT * 1000, value: 180, normal: 25, seconds: 20, fpsLimit: null }, 'inc-net')
}

/** A freeze where nothing the detective reads moved. */
export function unexplainedHitch(): LagIncident {
  const samples = run(0, 60, (i) => (i === DROP_AT ? { frametimeMs: 420, fps: 90 } : {}))
  return incidentFrom(samples, { kind: 'frametime', at: T0 + DROP_AT * 1000, value: 420, normal: 7, seconds: 1, fpsLimit: null }, 'inc-hitch')
}

/**
 * Thermal throttle: 10 minutes of play where, from minute 4 for 3 minutes, the GPU sat at 83 C with its clock
 * at 70% of maximum under full load (no driver reasons: inferred thermal), the rest at full clocks.
 */
export function thermalSummary(withTimes = true): NonNullable<SessionSummary['throttle']> {
  const samples: BnSample[] = []
  const start = GAME_START + 60_000
  for (let i = 0; i < 600; i++) {
    const hot = i >= 240 && i < 420
    samples.push({
      w: 1,
      ...(withTimes ? { at: start + i * 1000 } : {}),
      frames: 140,
      meanMs: 7.1,
      p99Ms: 12,
      cv: 0.1,
      cpu: 45,
      maxCore: 70,
      gpu: 97,
      ramFreePct: 40,
      commitPct: 50,
      disk: 3,
      gpuTemp: hot ? 83 : 68,
      cpuTemp: 60,
      clockMhz: hot ? 1764 : 2520,
      clockMaxMhz: 2520,
      ping: 25,
      thr: null
    })
  }
  const th = summarizeThrottle(throttleSeries(samples), EN.t)
  if (!th) throw new Error('fixture: no throttle summary')
  return th
}

function target(samples: { at: number; ms: number | null }[]): NetqTargetData {
  return { id: 'default-1', label: 'Cloudflare', host: '1.1.1.1', method: 'tcp', source: 'default', samples, stats: {} as NetqTargetData['stats'] } as NetqTargetData
}

/** The ping monitor's view of the game: 25 ms every 2 s, with `spike` seconds at 180 ms from minute 12. */
export function pingFromMonitor(spikeSeconds: number): RecapPing {
  const tracker = new RecapPingTracker()
  tracker.start('cs2', GAME_START)
  const all: { at: number; ms: number | null }[] = []
  for (let s = 0; s < 20 * 60; s += 2) {
    const at = GAME_START + 1000 + s * 1000
    const inSpike = s >= 720 && s < 720 + spikeSeconds
    all.push({ at, ms: inSpike ? 180 : 25 })
  }
  // The monitor keeps a rolling window; feed it in rounds of 60 samples.
  for (let i = 0; i < all.length; i += 60) tracker.observe([target(all.slice(Math.max(0, i - 10), i + 60))])
  const p = tracker.take('cs2')
  if (!p) throw new Error('fixture: no ping')
  return p
}
