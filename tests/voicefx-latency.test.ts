import { afterEach, describe, expect, it } from 'vitest'
import { VoiceFxEngine, type VoiceFxEngineOptions } from '../src/main/voicefx/engine'
import { FAKE_OUTPUTS, FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { parseVoiceFxLine } from '../src/main/voicefx/protocol'
import { KNOWN_VOICE_ENGINE_SHA256 } from '../src/main/voicefx/discovery'
import { liveDelayMs, VOICEFX_PRESETS, type VoiceFxStats } from '../src/shared/voicefx-effects'

const engines: VoiceFxEngine[] = []
afterEach(async () => {
  for (const e of engines.splice(0)) await e.shutdown()
})

const QUICK: Partial<VoiceFxEngineOptions> = { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null }

function engine(fake: FakeVoiceFxOptions = {}): VoiceFxEngine {
  const e = new VoiceFxEngine({ ...QUICK, launch: () => ({ command: 'fake', args: [] }), log: () => undefined, spawn: () => new FakeVoiceFxChild(fake) })
  engines.push(e)
  return e
}

const STATS = { event: 'stats', running: true, rate: 48000, blockMs: 10, procMsAvg: 1.1, procMsMax: 2.7, pitchDelayMs: 16.7, streamLatencyMs: { input: 23.4, output: 23.4 }, lastPreview: null }

describe('vfxlat: engine 1.2.0 live latency', () => {
  it('stats: hostApi and measuredMs are read; absent (engine 1.1.0) they are null; wrong types are problems', () => {
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, hostApi: 'WASAPI', measuredMs: 31.5 }))).toMatchObject({ ok: true, event: { hostApi: 'WASAPI', measuredMs: 31.5 } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, hostApi: 'WASAPI', measuredMs: null }))).toMatchObject({ ok: true, event: { measuredMs: null } })
    expect(parseVoiceFxLine(JSON.stringify(STATS))).toMatchObject({ ok: true, event: { hostApi: null, measuredMs: null } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, hostApi: 3 })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, measuredMs: 'fast' })).ok).toBe(false)
  })

  it('the live delay is the measured stream delay plus the pitch shifter, null while stopped or from an older engine', () => {
    const s: VoiceFxStats = { running: true, rate: 48000, blockMs: 10, procMsAvg: 1, procMsMax: 2, pitchDelayMs: 16.7, streamLatencyMs: { input: 23.4, output: 23.4 }, lastPreview: null, hostApi: 'WASAPI', measuredMs: 31.5, noise: null, cpuPercent: null } // noise: noise, cpuPercent
    expect(liveDelayMs(s)).toBe(48.2)
    expect(liveDelayMs({ ...s, measuredMs: null })).toBeNull()
  })

  it('the engine client passes the numbers on while running, and null measuredMs once stopped', async () => {
    const e = engine()
    await e.ensure()
    await e.start('Microphone (Fake USB Mic)', FAKE_OUTPUTS[2] as string, { ...VOICEFX_PRESETS.natural, monitorVolume: 30 })
    expect(await e.stats()).toMatchObject({ running: true, hostApi: 'WASAPI', measuredMs: 31.5 })
    await e.stop()
    expect(await e.stats()).toMatchObject({ running: false, hostApi: 'WASAPI', measuredMs: null })
  })

  it('an engine without the "latency" feature gives null for both', async () => {
    const e = engine({ features: ['effects', 'preview', 'stats'] })
    await e.ensure()
    expect(await e.stats()).toMatchObject({ hostApi: null, measuredMs: null })
  })

  it('the pinned engine build is a SHA-256', () => {
    expect(KNOWN_VOICE_ENGINE_SHA256).toMatch(/^[0-9A-F]{64}$/)
  })
})
