import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { VoiceFxEngine, type VoiceFxEngineOptions } from '../src/main/voicefx/engine'
import { FAKE_OUTPUTS, FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { parseVoiceFxLine } from '../src/main/voicefx/protocol'
import { VoiceFxService, type VoiceFxDeps } from '../src/main/voicefx/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { createDefaultVoiceFxFile, VOICEFX_DEFAULTS, VOICEFX_FILE, voiceFxFileSchema } from '../src/shared/voicefx'
import {
  effectsForEngine,
  effectsOf,
  estimatedDelayMs,
  needsEffectsEngine,
  presetFor,
  VOICEFX_EFFECT_KEYS,
  VOICEFX_EFFECT_RANGES,
  VOICEFX_PRESET_IDS,
  VOICEFX_PRESETS,
  type VoiceFxStats
} from '../src/shared/voicefx-effects'
import { tempDir, waitFor } from './fixtures/mic-helpers'

const engines: VoiceFxEngine[] = []
const services: VoiceFxService[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const e of engines.splice(0)) await e.shutdown()
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const QUICK: Partial<VoiceFxEngineOptions> = { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null }
const MIC = 'Microphone (Fake USB Mic)'
const CABLE = FAKE_OUTPUTS[2] as string

function engine(fake: FakeVoiceFxOptions = {}) {
  const children: FakeVoiceFxChild[] = []
  const e = new VoiceFxEngine({
    ...QUICK,
    launch: () => ({ command: 'fake', args: [] }),
    log: () => undefined,
    spawn: () => {
      const c = new FakeVoiceFxChild(fake)
      children.push(c)
      return c
    }
  })
  engines.push(e)
  return { e, children }
}

function service(fake: FakeVoiceFxOptions = {}, over: Partial<VoiceFxDeps> = {}) {
  const dir = tempDir('vizor-vfxp-')
  dirs.push(dir)
  const children: FakeVoiceFxChild[] = []
  const logs: string[] = []
  const deps: VoiceFxDeps = {
    filePath: path.join(dir, VOICEFX_FILE),
    safeMode: true,
    resourcesDir: path.join(dir, 'resources'),
    log: (l) => logs.push(l),
    hotkeysOff: null,
    registrar: { register: () => true, unregister: () => undefined },
    others: () => [],
    micRunning: () => false,
    push: () => undefined,
    pushLevel: () => undefined,
    engine: QUICK,
    // the fake engine with options, as safe mode would run it (spawn given: the options apply)
    spawn: () => {
      const c = new FakeVoiceFxChild(fake)
      children.push(c)
      return c
    },
    ...over
  }
  const s = new VoiceFxService(deps)
  services.push(s)
  return { s, children, logs, file: deps.filePath, dir }
}

const sets = (c: FakeVoiceFxChild | undefined): Record<string, unknown>[] => (c?.received ?? []).filter((m) => m['cmd'] === 'set')

describe('vfxpresets: protocol additions (backwards compatible)', () => {
  it('hello: features from engine 1.1.0, none from an older engine, a bad list is a problem', () => {
    expect(parseVoiceFxLine('{"event":"hello","version":"1.1.0","protocol":1,"features":["effects","preview","stats"],"error":null}')).toMatchObject({
      ok: true,
      event: { features: ['effects', 'preview', 'stats'] }
    })
    expect(parseVoiceFxLine('{"event":"hello","version":"1.0.1","protocol":1,"error":null}')).toMatchObject({ ok: true, event: { features: [] } })
    expect(parseVoiceFxLine('{"event":"hello","version":"1","protocol":1,"features":"effects"}').ok).toBe(false)
  })

  it('state carries previewing (false from an older engine); previewed and sampleReady are read', () => {
    expect(parseVoiceFxLine('{"event":"state","running":false,"previewing":true,"error":null}')).toMatchObject({ ok: true, event: { previewing: true } })
    expect(parseVoiceFxLine('{"event":"state","running":false,"error":null}')).toMatchObject({ ok: true, event: { previewing: false } })
    expect(parseVoiceFxLine('{"event":"previewed","id":5,"error":"no device"}')).toEqual({ ok: true, event: { event: 'previewed', id: 5, error: 'no device' } })
    expect(parseVoiceFxLine('{"event":"sampleReady","id":6,"error":null,"ms":4000}')).toEqual({ ok: true, event: { event: 'sampleReady', id: 6, error: null } })
  })

  it('stats: numbers required, latency and the last preview optional, wrong shapes are problems', () => {
    const line = {
      event: 'stats',
      id: 3,
      running: true,
      rate: 44100,
      blockMs: 23.22,
      procMsAvg: 2.1,
      procMsMax: 4,
      pitchDelayMs: 18.1,
      streamLatencyMs: { input: 40, output: 50 },
      lastPreview: { sampleMs: 3900, cached: false, renderMs: 44, seconds: 2.6, output: 'Headphones', outputLatencyMs: 90 }
    }
    const r = parseVoiceFxLine(JSON.stringify(line))
    expect(r).toEqual({ ok: true, event: { ...line, hostApi: null, measuredMs: null, noise: null, cpuPercent: null } }) // vfxlat, noise: absent from engine 1.1.0
    expect(parseVoiceFxLine(JSON.stringify({ ...line, streamLatencyMs: null, lastPreview: null })).ok).toBe(true)
    expect(parseVoiceFxLine(JSON.stringify({ ...line, rate: 'fast' })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...line, streamLatencyMs: { input: 1 } })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...line, lastPreview: { sampleMs: 1 } })).ok).toBe(false)
  })
})

describe('vfxpresets: presets and values', () => {
  it('every preset is inside every range and is found again by its values', () => {
    for (const id of VOICEFX_PRESET_IDS) {
      const p = VOICEFX_PRESETS[id]
      for (const k of VOICEFX_EFFECT_KEYS) {
        expect(p[k], `${id}.${k}`).toBeGreaterThanOrEqual(VOICEFX_EFFECT_RANGES[k].min)
        expect(p[k], `${id}.${k}`).toBeLessThanOrEqual(VOICEFX_EFFECT_RANGES[k].max)
      }
      expect(presetFor(p)).toBe(id)
      expect(voiceFxFileSchema.parse({ ...createDefaultVoiceFxFile(), ...p })).toBeTruthy()
    }
  })

  it('natural is the sound until now: the defaults, nothing beyond crackle and bass', () => {
    expect(presetFor(effectsOf(createDefaultVoiceFxFile()))).toBe('natural')
    expect(VOICEFX_PRESETS.natural).toMatchObject({ crackle: VOICEFX_DEFAULTS.crackle, bass: VOICEFX_DEFAULTS.bass })
    expect(needsEffectsEngine(VOICEFX_PRESETS.natural)).toBe(false)
    for (const id of VOICEFX_PRESET_IDS.filter((x) => x !== 'natural')) expect(needsEffectsEngine(VOICEFX_PRESETS[id]), id).toBe(true)
  })

  it('a moved slider is "custom"', () => {
    expect(presetFor({ ...VOICEFX_PRESETS.robot, robotFreq: 56 })).toBe('custom')
    expect(presetFor({ ...VOICEFX_PRESETS.natural, crackle: 36 })).toBe('custom')
  })

  it('an older engine is only sent crackle and bass', () => {
    expect(effectsForEngine(VOICEFX_PRESETS.deep, [])).toEqual({ crackle: 0, bass: 60 })
    expect(effectsForEngine({ pitch: 3 }, [])).toEqual({})
    expect(effectsForEngine(VOICEFX_PRESETS.deep, ['effects'])).toEqual(VOICEFX_PRESETS.deep)
  })

  it('the delay estimate adds device latency and the pitch shifter, and needs a running stream', () => {
    const s: VoiceFxStats = { running: true, rate: 44100, blockMs: 23.2, procMsAvg: 1, procMsMax: 2, pitchDelayMs: 18.1, streamLatencyMs: { input: 46.4, output: 46.4 }, lastPreview: null, hostApi: null, measuredMs: null, noise: null, cpuPercent: null } // vfxlat: hostApi, measuredMs; noise: noise, cpuPercent
    expect(estimatedDelayMs(s)).toBe(110.9)
    expect(estimatedDelayMs({ ...s, streamLatencyMs: null })).toBeNull()
  })

  it('IPC: a preset id and the effect ranges are checked', () => {
    expect(validateIpcArgs('voicefx:preset', ['robot'])).toEqual(['robot'])
    expect(() => validateIpcArgs('voicefx:preset', ['opera'])).toThrow()
    expect(() => validateIpcArgs('voicefx:preview', ['custom'])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ pitch: 13 }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ pitch: 2.5 }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ echoDelay: 20 }])).toThrow()
    expect(validateIpcArgs('voicefx:set', [{ pitch: -12, robotFreq: 300, echoDelay: 1000 }])).toEqual([{ pitch: -12, robotFreq: 300, echoDelay: 1000 }])
    expect(validateIpcArgs('voicefx:debug', [])).toEqual([])
  })
})

describe('vfxpresets: voicefx.json version 2', () => {
  const v1 = (over: Record<string, unknown> = {}) => ({
    version: 1,
    inputName: MIC,
    outputName: null,
    crackle: 35,
    bass: 40,
    monitorVolume: 30,
    ttsVoice: null,
    ttsRate: 0,
    ttsHear: true,
    phrases: ['gg'],
    hotkey: 'CommandOrControl+Shift+F6',
    enginePath: null,
    ...over
  })

  it('a version 1 file is upgraded: new effects off, everything else kept; the defaults read as Natural', () => {
    const dir = tempDir('vizor-vfxp-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    fs.writeFileSync(file, JSON.stringify(v1()))
    const { s } = service({}, { filePath: file })
    const f = s.snapshot().file
    expect(s.snapshot().loadError).toBeNull()
    expect(f).toMatchObject({ version: 4, inputName: MIC, crackle: 35, bass: 40, phrases: ['gg'], pitch: 0, robot: 0, radio: 0, echo: 0 }) // noise: 1 -> 2 -> 3; dfn: -> 4
    expect(presetFor(f)).toBe('natural')
  })

  it('tuned crackle and bass stay as they were and read as "custom"', () => {
    const dir = tempDir('vizor-vfxp-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    fs.writeFileSync(file, JSON.stringify(v1({ crackle: 70, bass: 10 })))
    const { s } = service({}, { filePath: file })
    expect(s.snapshot().file).toMatchObject({ crackle: 70, bass: 10 })
    expect(presetFor(s.snapshot().file)).toBe('custom')
  })
})

describe('vfxpresets: engine client (fake engine, no audio)', () => {
  it('reads the features; preview answers at once and ends with previewed', async () => {
    const { e, children } = engine({ previewMs: 50 })
    await e.ensure()
    expect(e.status().features).toEqual(['effects', 'preview', 'stats', 'latency', 'noise', 'deepfilter', 'incoming']) // vfxlat: engine 1.2.0; noise: 1.3.0; dfn: 1.4.0; mate: 1.5.0
    const done: (string | null)[] = []
    e.on('previewed', (err) => done.push(err))
    await e.preview({ text: 'hello', voice: null, effects: VOICEFX_PRESETS.robot })
    expect(e.status().previewing).toBe(true)
    expect(children[0]?.received.find((m) => m['cmd'] === 'preview')).toMatchObject({ text: 'hello', voice: null, effects: VOICEFX_PRESETS.robot })
    await waitFor(() => done.length === 1, 2000, 'previewed')
    expect(done).toEqual([null])
    expect(e.status().previewing).toBe(false)
  })

  it('a replaced preview does not end the new one; stopPreview ends it', async () => {
    const { e } = engine({ previewMs: 5000 })
    await e.ensure()
    const done: (string | null)[] = []
    e.on('previewed', (err) => done.push(err))
    await e.preview({ text: 'a', voice: null, effects: VOICEFX_PRESETS.deep })
    await e.preview({ text: 'a', voice: null, effects: VOICEFX_PRESETS.chipmunk })
    await new Promise((r) => setTimeout(r, 50))
    expect(e.status().previewing).toBe(true)
    expect(done).toEqual([])
    await e.stopPreview()
    await waitFor(() => done.length === 1, 2000, 'previewed after stop')
    expect(e.status().previewing).toBe(false)
  })

  it('stats and the protocol log (level and stats lines left out)', async () => {
    const { e } = engine()
    await e.ensure()
    await e.start(MIC, CABLE, { ...VOICEFX_PRESETS.natural, monitorVolume: 30 })
    await new Promise((r) => setTimeout(r, 250)) // a few level events
    const st = await e.stats()
    expect(st).toMatchObject({ running: true, rate: 44100, streamLatencyMs: { input: 46.4, output: 46.4 } })
    const log = e.protocolLog()
    expect(log.some((l) => l.dir === 'out' && l.line.includes('"cmd":"hello"'))).toBe(true)
    expect(log.some((l) => l.dir === 'in' && l.line.includes('"event":"state"'))).toBe(true)
    // the Debug view polls stats every second: neither those nor the level events fill the log
    expect(log.some((l) => l.line.includes('"event":"level"') || l.line.includes('"event":"stats"') || l.line.includes('"cmd":"stats"'))).toBe(false)
  })

  it('an older engine (no features): crackle and bass only, no preview, no stats', async () => {
    const { e, children } = engine({ features: [] })
    await e.ensure()
    await e.start(MIC, CABLE, { ...VOICEFX_PRESETS.deep, monitorVolume: 30 })
    expect(sets(children[0])[0]).toEqual({ cmd: 'set', crackle: 0, bass: 60, monitorVolume: 30, id: expect.any(Number) })
    await expect(e.preview({ text: 'a', voice: null, effects: VOICEFX_PRESETS.deep })).rejects.toThrow(/only has crackle and bass/)
    expect(await e.stats()).toBeNull()
    expect(children[0]?.received.some((m) => m['cmd'] === 'preview' || m['cmd'] === 'stats')).toBe(false)
  })
})

describe('vfxpresets: service', () => {
  it('a preset sets every value, saved and sent live while running', async () => {
    const { s, children, file } = service()
    await s.set({ inputName: MIC })
    await s.start()
    await s.setPreset('radio')
    expect(presetFor(s.snapshot().file)).toBe('radio')
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({ version: 4, ...VOICEFX_PRESETS.radio }) // noise: version 3; dfn: 4
    expect(sets(children[0]).at(-1)).toMatchObject(VOICEFX_PRESETS.radio)
  })

  it('start sends every effect value', async () => {
    const { s, children } = service()
    await s.setPreset('echo')
    await s.set({ inputName: MIC })
    await s.start()
    expect(sets(children[0]).at(-1)).toMatchObject({ ...VOICEFX_PRESETS.echo, monitorVolume: 30 })
  })

  it('an older engine refuses a preset beyond crackle and bass, with the reason; Natural still starts', async () => {
    const { s } = service({ features: [] })
    s.subscribe(true)
    await waitFor(() => s.snapshot().phase === 'ready', 2000, 'ready')
    await s.set({ inputName: MIC })
    await expect(s.setPreset('robot')).rejects.toThrow('This engine (version 1.0.0-fake) only has crackle and bass. The presets and the preview need engine version 1.1.0 or newer.')
    await expect(s.start()).rejects.toThrow(/only has crackle and bass/)
    await s.setPreset('natural')
    await s.start()
    expect(s.isRunning()).toBe(true)
  })

  it('opening the tab prepares the sample; a preview plays and ends', async () => {
    const { s, children } = service({ previewMs: 50 })
    s.subscribe(true)
    await waitFor(() => s.snapshot().sampleReady, 2000, 'sample ready')
    expect(children[0]?.received.find((m) => m['cmd'] === 'prepareSample')).toMatchObject({ text: 'Hello! This is how my voice sounds with this effect.', voice: null })
    const snap = await s.preview('chipmunk')
    expect(snap.previewing).toBe('chipmunk')
    expect(children[0]?.received.find((m) => m['cmd'] === 'preview')).toMatchObject({ effects: VOICEFX_PRESETS.chipmunk })
    await waitFor(() => s.snapshot().previewing === null, 2000, 'preview ended')
    expect(s.snapshot().error).toBeNull()
    // a preview never changes the saved values
    expect(presetFor(s.snapshot().file)).toBe('natural')
  })

  it('the preview uses the saved Speak voice', async () => {
    const { s, children } = service()
    await s.set({ ttsVoice: 'Microsoft Tolga' })
    await s.preview('deep')
    expect(children[0]?.received.find((m) => m['cmd'] === 'preview')).toMatchObject({ voice: 'Microsoft Tolga' })
  })

  it('never into the call: a default output that is the cable is refused and said plainly', async () => {
    const { s } = service({ defaultOutputIsCable: true })
    await expect(s.preview('robot')).rejects.toThrow(/default output is the cable/)
    expect(s.snapshot().error).toMatch(/default output is the cable/)
    expect(s.snapshot().previewing).toBeNull()
  })

  it('the preview is sent with the preset values even while the voice changer runs another one', async () => {
    const { s, children } = service({ previewMs: 5000 })
    await s.set({ inputName: MIC })
    await s.start()
    await s.preview('robot')
    expect(s.isRunning()).toBe(true)
    expect(children[0]?.received.find((m) => m['cmd'] === 'preview')).toMatchObject({ effects: VOICEFX_PRESETS.robot })
    expect(sets(children[0]).some((m) => m['robot'] === VOICEFX_PRESETS.robot.robot)).toBe(false)
    await s.stopPreview()
    expect(s.snapshot().previewing).toBeNull()
  })

  it('debug: version, features, stats and the log', async () => {
    const { s } = service()
    s.subscribe(true)
    await waitFor(() => s.snapshot().phase === 'ready', 2000, 'ready')
    const d = await s.debug()
    expect(d.version).toBe('1.0.0-fake')
    expect(d.features).toContain('stats')
    expect(d.stats).toMatchObject({ running: false, streamLatencyMs: null })
    expect(d.log.length).toBeGreaterThan(0)
  })
})
