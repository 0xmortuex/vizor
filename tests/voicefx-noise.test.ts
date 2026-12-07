/**
 * noise: noise suppression on the Voice changer tab (vizor-voice-engine 1.3.0, feature "noise"), with the
 * in-process fake engine: no audio device is opened and nothing is played.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { parseVoiceFxLine } from '../src/main/voicefx/protocol'
import { VoiceFxService, type VoiceFxDeps } from '../src/main/voicefx/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { createDefaultVoiceFxFile, VOICEFX_FILE, VOICEFX_FILE_VERSION, voiceFxFileSchema } from '../src/shared/voicefx'
import { estimatedDelayMs, liveDelayMs, presetFor, VOICEFX_PRESETS, type VoiceFxStats } from '../src/shared/voicefx-effects'
import { tempDir, waitFor } from './fixtures/mic-helpers'

const services: VoiceFxService[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const MIC = 'Microphone (Fake USB Mic)'

function service(fake: FakeVoiceFxOptions = {}, over: Partial<VoiceFxDeps> = {}) {
  const dir = tempDir('vizor-noise-')
  dirs.push(dir)
  const children: FakeVoiceFxChild[] = []
  const deps: VoiceFxDeps = {
    filePath: path.join(dir, VOICEFX_FILE),
    safeMode: true,
    resourcesDir: path.join(dir, 'resources'),
    log: () => undefined,
    hotkeysOff: null,
    registrar: { register: () => true, unregister: () => undefined },
    others: () => [],
    micRunning: () => false,
    push: () => undefined,
    pushLevel: () => undefined,
    engine: { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null },
    spawn: () => {
      const c = new FakeVoiceFxChild(fake)
      children.push(c)
      return c
    },
    ...over
  }
  const s = new VoiceFxService(deps)
  services.push(s)
  return { s, children, file: deps.filePath, dir }
}

const sets = (c: FakeVoiceFxChild | undefined): Record<string, unknown>[] => (c?.received ?? []).filter((m) => m['cmd'] === 'set')

async function ready(s: VoiceFxService): Promise<void> {
  s.subscribe(true)
  await waitFor(() => s.snapshot().phase === 'ready', 2000, 'ready')
}

const STATS = { event: 'stats', id: 4, running: true, rate: 48000, blockMs: 10, procMsAvg: 1.4, procMsMax: 3, pitchDelayMs: 0, streamLatencyMs: { input: 10, output: 12 }, lastPreview: null, hostApi: 'WASAPI', measuredMs: 30 }

describe('noise: protocol', () => {
  it('hello carries noiseError (null when absent)', () => {
    expect(parseVoiceFxLine('{"event":"hello","version":"1.3.0","protocol":1,"features":["noise"],"error":null,"noiseError":null}')).toMatchObject({ ok: true, event: { features: ['noise'], noiseError: null } })
    expect(parseVoiceFxLine('{"event":"hello","version":"1.3.0","protocol":1,"features":[],"error":null,"noiseError":"rnnoise.dll was not found"}')).toMatchObject({
      ok: true,
      event: { noiseError: 'rnnoise.dll was not found' }
    })
    expect(parseVoiceFxLine('{"event":"hello","version":"1.2.0","protocol":1,"features":[],"error":null}')).toMatchObject({ ok: true, event: { noiseError: null } })
  })

  it('stats: noise and cpuPercent are read, absent from older engines, wrong shapes are problems', () => {
    const noise = { on: true, strength: 80, delayMs: 10, msAvg: 0.3, msMax: 0.9, speech: 0.7 }
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise, cpuPercent: 4.5 }))).toMatchObject({ ok: true, event: { noise, cpuPercent: 4.5 } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...noise, speech: null }, cpuPercent: null }))).toMatchObject({ ok: true, event: { noise: { speech: null }, cpuPercent: null } })
    expect(parseVoiceFxLine(JSON.stringify(STATS))).toMatchObject({ ok: true, event: { noise: null, cpuPercent: null } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { on: 'yes' } })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...noise, speech: 'loud' } })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise, cpuPercent: 'high' })).ok).toBe(false)
  })

  it('both delay figures add the 10 ms of noise suppression while it is on', () => {
    const base: VoiceFxStats = { running: true, rate: 48000, blockMs: 10, procMsAvg: 1, procMsMax: 2, pitchDelayMs: 16.7, streamLatencyMs: { input: 10, output: 12 }, lastPreview: null, hostApi: 'WASAPI', measuredMs: 30, noise: null, cpuPercent: null }
    const noise = { on: true, strength: 100, delayMs: 10, msAvg: 0.3, msMax: 1, speech: null }
    const on: VoiceFxStats = { ...base, noise }
    expect(liveDelayMs(base)).toBe(46.7)
    expect(liveDelayMs(on)).toBe(56.7)
    expect(estimatedDelayMs(on)).toBe(48.7)
    expect(liveDelayMs({ ...on, noise: { ...noise, on: false, delayMs: 0 } })).toBe(46.7)
  })
})

describe('noise: voicefx.json version 3', () => {
  it('new files have it off at full strength; the schema checks the values', () => {
    const f = createDefaultVoiceFxFile()
    expect(VOICEFX_FILE_VERSION).toBe(4) // dfn: 4
    expect(f).toMatchObject({ version: 4, noiseSuppression: false, noiseStrength: 100 })
    expect(() => voiceFxFileSchema.parse({ ...f, noiseStrength: 101 })).toThrow()
    expect(() => voiceFxFileSchema.parse({ ...f, noiseSuppression: 'on' })).toThrow()
  })

  it('a version 2 file is upgraded with suppression off and everything else kept', () => {
    const dir = tempDir('vizor-noise-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    const v2: Record<string, unknown> = { ...createDefaultVoiceFxFile(), ...VOICEFX_PRESETS.robot, inputName: MIC, phrases: ['gg'], version: 2 }
    delete v2['noiseSuppression']
    delete v2['noiseStrength']
    fs.writeFileSync(file, JSON.stringify(v2))
    const { s } = service({}, { filePath: file })
    expect(s.snapshot().loadError).toBeNull()
    expect(s.snapshot().file).toMatchObject({ version: 4, noiseSuppression: false, noiseStrength: 100, inputName: MIC, phrases: ['gg'] }) // dfn: 2 -> 3 -> 4
    expect(presetFor(s.snapshot().file)).toBe('robot')
  })

  it('IPC: the switch and the strength are checked', () => {
    expect(validateIpcArgs('voicefx:set', [{ noiseSuppression: true, noiseStrength: 60 }])).toEqual([{ noiseSuppression: true, noiseStrength: 60 }])
    expect(() => validateIpcArgs('voicefx:set', [{ noiseSuppression: 1 }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ noiseStrength: -1 }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ noiseStrength: 150 }])).toThrow()
  })
})

describe('noise: service with the fake engine', () => {
  it('suppression only: Natural + suppression starts, and start sends both', async () => {
    const { s, children, file } = service()
    await s.setPreset('natural')
    await s.set({ inputName: MIC, noiseSuppression: true, noiseStrength: 80 })
    await s.start()
    expect(s.isRunning()).toBe(true)
    expect(sets(children[0]).at(-1)).toMatchObject({ ...VOICEFX_PRESETS.natural, suppressor: 'rnnoise', noiseStrength: 80, monitorVolume: 30 }) // dfn: an engine 1.4.0 gets on + the choice as suppressor
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ version: 4, noiseSuppression: true, noiseStrength: 80 }) // dfn: 4
  })

  it('switching it and the strength while running is sent live, without a restart', async () => {
    const { s, children } = service()
    await s.set({ inputName: MIC })
    await s.start()
    const starts = (children[0]?.received ?? []).filter((m) => m['cmd'] === 'start').length
    await s.set({ noiseSuppression: true })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', suppressor: 'rnnoise', id: expect.any(Number) }) // dfn: suppressor (engine 1.4.0)
    await s.set({ noiseStrength: 40 })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', noiseStrength: 40, id: expect.any(Number) })
    await s.set({ noiseSuppression: false })
    expect(sets(children[0]).at(-1)).toMatchObject({ suppressor: 'off' }) // dfn: suppressor (engine 1.4.0)
    expect((children[0]?.received ?? []).filter((m) => m['cmd'] === 'start').length).toBe(starts)
    expect(s.isRunning()).toBe(true)
    const st = (await s.debug()).stats
    expect(st?.noise).toMatchObject({ on: false, strength: 40, delayMs: 0 })
  })

  it('the Debug numbers show it on with its delay and the CPU', async () => {
    const { s } = service()
    await s.set({ inputName: MIC, noiseSuppression: true })
    await s.start()
    const st = (await s.debug()).stats
    expect(st?.noise).toMatchObject({ on: true, strength: 100, delayMs: 10 })
    expect(st?.cpuPercent).toBe(4.2)
    expect(st && liveDelayMs(st)).toBe(Math.round((31.5 + 18.1 + 10) * 10) / 10)
  })

  it('an older engine (no "noise") refuses to turn it on before saving, says why, and is sent nothing', async () => {
    const { s, children, file } = service({ features: ['effects', 'preview', 'stats', 'latency'] })
    await ready(s)
    await expect(s.set({ noiseSuppression: true })).rejects.toThrow('This engine (version 1.0.0-fake) has no noise suppression. It needs engine version 1.3.0 or newer. Turn noise suppression off or update the engine.')
    expect(s.snapshot().file.noiseSuppression).toBe(false)
    expect(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).noiseSuppression : false).toBe(false)
    await s.set({ inputName: MIC, noiseStrength: 50 })
    await s.start()
    expect(sets(children[0]).some((m) => 'noise' in m || 'noiseStrength' in m)).toBe(false)
    expect(s.snapshot().noiseError).toBeNull()
  })

  it('a saved "on" with an older engine refuses to start with the reason; turned off it starts', async () => {
    const dir = tempDir('vizor-noise-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    fs.writeFileSync(file, JSON.stringify({ ...createDefaultVoiceFxFile(), inputName: MIC, noiseSuppression: true }))
    const { s } = service({ features: ['effects', 'preview', 'stats', 'latency'] }, { filePath: file })
    await ready(s)
    await expect(s.start()).rejects.toThrow(/has no noise suppression/)
    await s.set({ noiseSuppression: false })
    await s.start()
    expect(s.isRunning()).toBe(true)
  })

  it('an engine whose rnnoise did not load passes its reason to the tab and refuses with it', async () => {
    const { s } = service({ noiseError: 'noise suppression is not available: rnnoise.dll was not found at C:\\x\\rnnoise.dll' })
    await ready(s)
    expect(s.snapshot().engineFeatures).not.toContain('noise')
    expect(s.snapshot().noiseError).toBe('noise suppression is not available: rnnoise.dll was not found at C:\\x\\rnnoise.dll')
    await expect(s.set({ noiseSuppression: true })).rejects.toThrow('Noise suppression could not be turned on: noise suppression is not available: rnnoise.dll was not found at C:\\x\\rnnoise.dll')
  })

  it('the preview never carries it (its sample is a clean voice)', async () => {
    const { s, children } = service({ previewMs: 30 })
    await s.set({ noiseSuppression: true })
    await ready(s)
    await s.preview('robot')
    const p = (children[0]?.received ?? []).find((m) => m['cmd'] === 'preview')
    expect(p?.['effects']).toEqual(VOICEFX_PRESETS.robot)
  })
})
