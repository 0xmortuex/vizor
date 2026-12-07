/**
 * dfn: the noise suppressor on the Voice changer tab: Standard (RNNoise) or Strong (AI) (DeepFilterNet3,
 * vizor-voice-engine 1.4.0, feature "deepfilter"), and Strong's attenuation limit. With the in-process fake
 * engine: no audio device is opened and nothing is played.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { parseVoiceFxLine } from '../src/main/voicefx/protocol'
import { VoiceFxService, type VoiceFxDeps } from '../src/main/voicefx/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { createDefaultVoiceFxFile, VOICEFX_FILE, voiceFxFileSchema } from '../src/shared/voicefx'
import { liveDelayMs, VOICEFX_PRESETS } from '../src/shared/voicefx-effects'
import { tempDir, waitFor } from './fixtures/mic-helpers'

const services: VoiceFxService[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const MIC = 'Microphone (Fake USB Mic)'
/** What engine 1.3.0 says in hello: noise suppression (RNNoise) only. */
const ENGINE_1_3: FakeVoiceFxOptions = { version: '1.3.0', features: ['effects', 'preview', 'stats', 'latency', 'noise'] }

function service(fake: FakeVoiceFxOptions = {}, over: Partial<VoiceFxDeps> = {}) {
  const dir = tempDir('vizor-dfn-')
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
  return { s, children, file: deps.filePath }
}

const sets = (c: FakeVoiceFxChild | undefined): Record<string, unknown>[] => (c?.received ?? []).filter((m) => m['cmd'] === 'set')
const starts = (c: FakeVoiceFxChild | undefined): number => (c?.received ?? []).filter((m) => m['cmd'] === 'start').length

async function ready(s: VoiceFxService): Promise<void> {
  s.subscribe(true)
  await waitFor(() => s.snapshot().phase === 'ready', 2000, 'ready')
}

const STATS = { event: 'stats', id: 4, running: true, rate: 48000, blockMs: 10, procMsAvg: 1.4, procMsMax: 3, pitchDelayMs: 0, streamLatencyMs: { input: 10, output: 12 }, lastPreview: null, hostApi: 'WASAPI', measuredMs: 30 }
const NOISE_1_3 = { on: true, strength: 100, delayMs: 10, msAvg: 0.3, msMax: 0.9, speech: 0.7 }

describe('dfn: protocol', () => {
  it('hello carries deepfilterError (null when absent, as from engine 1.3.0)', () => {
    expect(parseVoiceFxLine('{"event":"hello","version":"1.4.0","protocol":1,"features":["noise","deepfilter"],"error":null,"noiseError":null,"deepfilterError":null}')).toMatchObject({
      ok: true,
      event: { features: ['noise', 'deepfilter'], deepfilterError: null }
    })
    expect(parseVoiceFxLine('{"event":"hello","version":"1.4.0","protocol":1,"features":["noise"],"error":null,"noiseError":null,"deepfilterError":"deep_filter_ladspa.dll was not found"}')).toMatchObject({
      ok: true,
      event: { deepfilterError: 'deep_filter_ladspa.dll was not found' }
    })
    expect(parseVoiceFxLine('{"event":"hello","version":"1.3.0","protocol":1,"features":["noise"],"error":null,"noiseError":null}')).toMatchObject({ ok: true, event: { deepfilterError: null } })
  })

  it('stats: the suppressor, its limit, underruns and model load are read; 1.3.0 stats have none; wrong shapes are problems', () => {
    const noise = { ...NOISE_1_3, speech: null, delayMs: 40, suppressor: 'deepfilter', attenLimit: 24, underruns: 1, loadMs: 590.2 }
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise, cpuPercent: 14 }))).toMatchObject({ ok: true, event: { noise } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...noise, loadMs: null } }))).toMatchObject({ ok: true, event: { noise: { loadMs: null } } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: NOISE_1_3 }))).toMatchObject({ ok: true, event: { noise: { suppressor: null, attenLimit: null, underruns: null, loadMs: null } } })
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...noise, suppressor: 1 } })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...noise, underruns: 'many' } })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...noise, attenLimit: '24' } })).ok).toBe(false)
  })

  it('both delay figures add Strong\'s 40 ms', () => {
    const r = parseVoiceFxLine(JSON.stringify({ ...STATS, noise: { ...NOISE_1_3, delayMs: 40, suppressor: 'deepfilter', attenLimit: 100, underruns: 0, loadMs: 600 } }))
    if (!r.ok || r.event.event !== 'stats') throw new Error('not parsed')
    expect(liveDelayMs({ ...r.event, cpuPercent: null })).toBe(70)
  })
})

describe('dfn: voicefx.json version 4', () => {
  it('new files use Standard with no limit; the schema checks the values', () => {
    const f = createDefaultVoiceFxFile()
    expect(f).toMatchObject({ version: 4, noiseSuppressor: 'rnnoise', noiseAttenLimit: 100 })
    expect(() => voiceFxFileSchema.parse({ ...f, noiseSuppressor: 'krisp' })).toThrow()
    expect(() => voiceFxFileSchema.parse({ ...f, noiseAttenLimit: 5 })).toThrow()
    expect(() => voiceFxFileSchema.parse({ ...f, noiseAttenLimit: 101 })).toThrow()
    expect(() => voiceFxFileSchema.parse({ ...f, noiseAttenLimit: 12.5 })).toThrow()
    expect(voiceFxFileSchema.parse({ ...f, noiseSuppressor: 'deepfilter', noiseAttenLimit: 6 })).toMatchObject({ noiseSuppressor: 'deepfilter', noiseAttenLimit: 6 })
  })

  it('a version 3 file is upgraded to Standard with everything else kept', () => {
    const dir = tempDir('vizor-dfn-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    const v3: Record<string, unknown> = { ...createDefaultVoiceFxFile(), ...VOICEFX_PRESETS.robot, inputName: MIC, noiseSuppression: true, noiseStrength: 70, version: 3 }
    delete v3['noiseSuppressor']
    delete v3['noiseAttenLimit']
    fs.writeFileSync(file, JSON.stringify(v3))
    const { s } = service({}, { filePath: file })
    expect(s.snapshot().loadError).toBeNull()
    expect(s.snapshot().file).toMatchObject({ version: 4, noiseSuppression: true, noiseStrength: 70, noiseSuppressor: 'rnnoise', noiseAttenLimit: 100, inputName: MIC, ...VOICEFX_PRESETS.robot })
  })

  it('IPC: the choice and the limit are checked', () => {
    expect(validateIpcArgs('voicefx:set', [{ noiseSuppressor: 'deepfilter', noiseAttenLimit: 20 }])).toEqual([{ noiseSuppressor: 'deepfilter', noiseAttenLimit: 20 }])
    expect(() => validateIpcArgs('voicefx:set', [{ noiseSuppressor: 'off' }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ noiseAttenLimit: 0 }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ noiseAttenLimit: 'max' }])).toThrow()
  })
})

describe('dfn: service with a 1.4.0 fake engine', () => {
  it('Strong saved before starting: start sends it with its limit', async () => {
    const { s, children, file } = service()
    await s.setPreset('natural')
    await s.set({ inputName: MIC, noiseSuppression: true, noiseSuppressor: 'deepfilter', noiseAttenLimit: 24 })
    await s.start()
    expect(s.isRunning()).toBe(true)
    expect(sets(children[0]).at(-1)).toMatchObject({ ...VOICEFX_PRESETS.natural, suppressor: 'deepfilter', attenLimit: 24, monitorVolume: 30 })
    expect(sets(children[0]).at(-1)).not.toHaveProperty('noise')
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ version: 4, noiseSuppression: true, noiseSuppressor: 'deepfilter', noiseAttenLimit: 24 })
  })

  it('switching Standard, Strong and off while running is sent live, without a restart', async () => {
    const { s, children } = service()
    await s.set({ inputName: MIC, noiseSuppression: true })
    await s.start()
    const before = starts(children[0])
    await s.set({ noiseSuppressor: 'deepfilter' })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', suppressor: 'deepfilter', id: expect.any(Number) })
    await s.set({ noiseAttenLimit: 12 })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', attenLimit: 12, id: expect.any(Number) })
    await s.set({ noiseSuppression: false })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', suppressor: 'off', id: expect.any(Number) })
    await s.set({ noiseSuppression: true })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', suppressor: 'deepfilter', id: expect.any(Number) })
    await s.set({ noiseSuppressor: 'rnnoise' })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', suppressor: 'rnnoise', id: expect.any(Number) })
    expect(starts(children[0])).toBe(before)
    expect(s.isRunning()).toBe(true)
  })

  it('choosing while it is off is kept and sent as off (nothing starts)', async () => {
    const { s, children } = service()
    await s.set({ inputName: MIC })
    await s.start()
    await s.set({ noiseSuppressor: 'deepfilter' })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', suppressor: 'off', id: expect.any(Number) })
    expect(s.snapshot().file).toMatchObject({ noiseSuppression: false, noiseSuppressor: 'deepfilter' })
    const st = (await s.debug()).stats
    expect(st?.noise).toMatchObject({ on: false, delayMs: 0 })
  })

  it('the Debug numbers: Strong on, its 40 ms, limit, model load and underruns', async () => {
    const { s } = service()
    await s.set({ inputName: MIC, noiseSuppression: true, noiseSuppressor: 'deepfilter', noiseAttenLimit: 30 })
    await s.start()
    const d = await s.debug()
    expect(d.features).toContain('deepfilter')
    expect(d.stats?.noise).toMatchObject({ on: true, delayMs: 40, suppressor: 'deepfilter', attenLimit: 30, underruns: 0, loadMs: 590.2, speech: null })
    expect(d.stats && liveDelayMs(d.stats)).toBe(Math.round((31.5 + 18.1 + 40) * 10) / 10)
    expect(s.snapshot().deepfilterError).toBeNull()
  })

  it('the preview never carries it', async () => {
    const { s, children } = service({ previewMs: 30 })
    await s.set({ noiseSuppression: true, noiseSuppressor: 'deepfilter' })
    await ready(s)
    await s.preview('robot')
    const p = (children[0]?.received ?? []).find((m) => m['cmd'] === 'preview')
    expect(p?.['effects']).toEqual(VOICEFX_PRESETS.robot)
  })
})

describe('dfn: an engine without Strong', () => {
  const NEEDS = 'Strong (AI) noise suppression needs voice engine 1.4.0 or newer. This engine is version 1.3.0. Choose Standard or update the engine.'

  it('engine 1.3.0: choosing Strong is refused before saving, with the version, and nothing is sent', async () => {
    const { s, children, file } = service(ENGINE_1_3)
    await ready(s)
    expect(s.snapshot().engineVersion).toBe('1.3.0')
    await expect(s.set({ noiseSuppressor: 'deepfilter' })).rejects.toThrow(NEEDS)
    await expect(s.set({ noiseSuppression: true, noiseSuppressor: 'deepfilter' })).rejects.toThrow(NEEDS)
    expect(s.snapshot().file).toMatchObject({ noiseSuppression: false, noiseSuppressor: 'rnnoise' })
    expect(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).noiseSuppressor : 'rnnoise').toBe('rnnoise')
    expect(sets(children[0]).some((m) => 'suppressor' in m || 'attenLimit' in m)).toBe(false)
  })

  it('engine 1.3.0: Standard still works the 1.3.0 way (noise, never suppressor or attenLimit)', async () => {
    const { s, children } = service(ENGINE_1_3)
    await s.set({ inputName: MIC, noiseSuppression: true, noiseStrength: 60 })
    await s.start()
    expect(sets(children[0]).at(-1)).toMatchObject({ noise: true, noiseStrength: 60 })
    await s.set({ noiseAttenLimit: 20 }) // saved for later, not sent
    await s.set({ noiseSuppression: false })
    expect(sets(children[0]).at(-1)).toEqual({ cmd: 'set', noise: false, id: expect.any(Number) })
    expect(sets(children[0]).some((m) => 'suppressor' in m || 'attenLimit' in m)).toBe(false)
    expect(s.snapshot().file.noiseAttenLimit).toBe(20)
  })

  it('a saved Strong with engine 1.3.0 refuses to start with the reason; Standard then starts', async () => {
    const dir = tempDir('vizor-dfn-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    fs.writeFileSync(file, JSON.stringify({ ...createDefaultVoiceFxFile(), inputName: MIC, noiseSuppression: true, noiseSuppressor: 'deepfilter' }))
    const { s } = service(ENGINE_1_3, { filePath: file })
    await ready(s)
    await expect(s.start()).rejects.toThrow(NEEDS)
    expect(s.snapshot().error).toBe(NEEDS)
    expect(s.isRunning()).toBe(false)
    await s.set({ noiseSuppressor: 'rnnoise' })
    await s.start()
    expect(s.isRunning()).toBe(true)
  })

  it('a saved Strong that is off does not stop engine 1.3.0 from starting', async () => {
    const dir = tempDir('vizor-dfn-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    fs.writeFileSync(file, JSON.stringify({ ...createDefaultVoiceFxFile(), inputName: MIC, noiseSuppression: false, noiseSuppressor: 'deepfilter' }))
    const { s, children } = service(ENGINE_1_3, { filePath: file })
    await s.start()
    expect(s.isRunning()).toBe(true)
    expect(sets(children[0]).at(-1)).toMatchObject({ noise: false })
  })

  it('engine 1.4.0 whose DeepFilterNet did not load passes its reason to the tab and refuses with it', async () => {
    const reason = 'strong noise suppression (DeepFilterNet) is not available: deep_filter_ladspa.dll was not found at C:\\x\\deep_filter_ladspa.dll'
    const { s } = service({ version: '1.4.0', deepfilterError: reason })
    await ready(s)
    expect(s.snapshot().engineFeatures).not.toContain('deepfilter')
    expect(s.snapshot().engineFeatures).toContain('noise')
    expect(s.snapshot().deepfilterError).toBe(reason)
    await expect(s.set({ noiseSuppressor: 'deepfilter' })).rejects.toThrow(`Strong (AI) noise suppression cannot be used: ${reason}`)
    await s.set({ noiseSuppression: true }) // Standard is fine
    expect(s.snapshot().file).toMatchObject({ noiseSuppression: true, noiseSuppressor: 'rnnoise' })
  })
})
