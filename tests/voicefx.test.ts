import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { locateVoiceEngine } from '../src/main/voicefx/discovery'
import { VoiceFxEngine, type VoiceFxEngineOptions } from '../src/main/voicefx/engine'
import { FAKE_OUTPUTS, FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { parseVoiceFxLine } from '../src/main/voicefx/protocol'
import { VoiceFxService, type VoiceFxDeps } from '../src/main/voicefx/service'
import { MicService } from '../src/main/mic/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'
import { voicesForLanguage, addPhrase, createDefaultVoiceFxFile, resolveVoiceFxOutput, VOICEFX_FILE, VOICEFX_MAX_PHRASES, voiceFxHasCable, type VoiceFxSnapshot } from '../src/shared/voicefx'
import { AUDIO_TABS, resolveAudioPage } from '../src/shared/audio-hub'
import { FAKE_ENGINE, FAST, tempDir, waitFor } from './fixtures/mic-helpers'

const engines: VoiceFxEngine[] = []
const services: { shutdown: () => Promise<string[]> }[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const e of engines.splice(0)) await e.shutdown()
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const QUICK: Partial<VoiceFxEngineOptions> = { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null }

function engine(fake: FakeVoiceFxOptions | ((n: number) => FakeVoiceFxOptions) = {}, extra: Partial<VoiceFxEngineOptions> = {}) {
  const logs: string[] = []
  const children: FakeVoiceFxChild[] = []
  const e = new VoiceFxEngine({
    ...QUICK,
    launch: () => ({ command: 'fake', args: [] }),
    log: (l) => logs.push(l),
    spawn: () => {
      const c = new FakeVoiceFxChild(typeof fake === 'function' ? fake(children.length) : fake)
      children.push(c)
      return c
    },
    ...extra
  })
  engines.push(e)
  return { e, logs, children }
}

describe('voicefx line protocol', () => {
  it('reads every event the engine sends', () => {
    expect(parseVoiceFxLine('{"event":"hello","id":1,"version":"1.0.0","protocol":1,"audio":"MME","error":null}')).toEqual({
      ok: true,
      event: { event: 'hello', id: 1, version: '1.0.0', protocol: 1, error: null, features: [], noiseError: null, deepfilterError: null } // noise: noiseError; dfn: deepfilterError
    })
    const d = parseVoiceFxLine('\ufeff{"event":"devices","id":2,"inputs":["Mic "],"outputs":["CABLE Input (VB-Audio Virtual C"],"defaultInput":"Mic ","defaultOutput":null}')
    expect(d).toEqual({ ok: true, event: { event: 'devices', id: 2, inputs: ['Mic '], outputs: ['CABLE Input (VB-Audio Virtual C'], defaultInput: 'Mic ', defaultOutput: null } })
    expect(parseVoiceFxLine('{"event":"level","level":4}')).toEqual({ ok: true, event: { event: 'level', level: 1 } })
    expect(parseVoiceFxLine('{"event":"voices","id":3,"voices":[{"name":"Microsoft Tolga","engine":"winrt"}]}').ok).toBe(true)
    expect(parseVoiceFxLine('{"event":"spoken","id":4,"error":"no device"}')).toEqual({ ok: true, event: { event: 'spoken', id: 4, error: 'no device' } })
  })

  it('retains voice language metadata and rejects malformed language tags', () => {
    const result = parseVoiceFxLine(JSON.stringify({ event: 'voices', voices: [{ name: 'Tolga', engine: 'winrt', language: 'tr-TR' }] }))
    expect(result).toEqual({ ok: true, event: { event: 'voices', voices: [{ name: 'Tolga', engine: 'winrt', language: 'tr-TR' }] } })
    expect(parseVoiceFxLine(JSON.stringify({ event: 'voices', voices: [{ name: 'Tolga', engine: 'winrt', language: 3 }] })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ event: 'voices', voices: [{ name: 'Tolga', engine: 'winrt', language: '<bad>' }] })).ok).toBe(false)
  })

  it('turns bad lines into problems, never exceptions', () => {
    for (const line of ['', 'not json', '[1]', '{"x":1}', '{"event":"state"}', '{"event":"voices","voices":[{"name":"x","engine":"other"}]}', '{"event":"nope"}', '{"event":"hello","version":"1"}']) {
      const r = parseVoiceFxLine(line)
      expect(r.ok, line).toBe(false)
    }
  })
})

describe('where the engine is looked for', () => {
  it('setting, then resources, then the engine project build; says every place it looked', () => {
    const tried = locateVoiceEngine({ setting: 'D:\\x.exe', resourcesDir: 'R', distPath: 'C:\\dist\\vizor-voice-engine.exe', exists: () => false })
    expect(tried.path).toBeNull()
    expect(tried.tried.map((x) => x.source)).toEqual(['setting', 'resources', 'dist'])
    expect(tried.tried[1]?.path).toBe(path.join('R', 'engine', 'vizor-voice-engine.exe'))
    const hit = locateVoiceEngine({ setting: null, resourcesDir: 'R', distPath: 'C:\\dist\\vizor-voice-engine.exe', exists: (p) => p.startsWith('C:\\dist') })
    expect(hit).toMatchObject({ path: 'C:\\dist\\vizor-voice-engine.exe', source: 'dist' })
  })
})

describe('shared helpers', () => {
  it('filters voices by their Windows language without assuming unknown voices are English', () => {
    const voices = [{ name: 'Tolga', engine: 'winrt', language: 'tr-TR' }, { name: 'Zira', engine: 'sapi', language: 'en-US' }, { name: 'Legacy', engine: 'sapi' }] as const
    expect(voicesForLanguage(voices, 'tr').map((v) => v.name)).toEqual(['Tolga'])
    expect(voicesForLanguage(voices, 'en').map((v) => v.name)).toEqual(['Zira'])
    expect(voicesForLanguage(voices, 'all')).toHaveLength(3)
  })

  it('defaults to the cable output and keeps a chosen one', () => {
    expect(resolveVoiceFxOutput(null, ['Speakers', 'CABLE Input (VB-Audio Virtual C'])).toBe('CABLE Input (VB-Audio Virtual C')
    expect(resolveVoiceFxOutput('Speakers', ['Speakers', 'CABLE Input (VB-Audio Virtual C'])).toBe('Speakers')
    expect(resolveVoiceFxOutput(null, ['Speakers'])).toBeNull()
    expect(voiceFxHasCable(['CABLE Output (VB-Audio Virtual'])).toBe(false)
  })

  it('saved phrases: trimmed, no duplicates, a full list says so', () => {
    expect(addPhrase(['gg'], '  gg ')).toEqual(['gg'])
    expect(addPhrase([], ' merhaba ')).toEqual(['merhaba'])
    expect(addPhrase(Array.from({ length: VOICEFX_MAX_PHRASES }, (_, i) => `p${i}`), 'one more')).toBeNull()
  })

  it('the tab is on the Audio page and reachable by id', () => {
    expect(AUDIO_TABS).toContain('voicefx')
    expect(resolveAudioPage('audio:voicefx')).toEqual({ page: 'audio', tab: 'voicefx' })
  })

  it('IPC arguments are checked', () => {
    expect(() => validateIpcArgs('voicefx:speak', ['   '])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ crackle: 150 }])).toThrow()
    expect(() => validateIpcArgs('voicefx:set', [{ volume: 1 }])).toThrow()
    expect(validateIpcArgs('voicefx:set', [{ crackle: 20, ttsRate: -3 }])).toEqual([{ crackle: 20, ttsRate: -3 }])
    expect(validateIpcArgs('voicefx:setHotkey', [null])).toEqual([null])
  })

  it('voicefx.json is a listed data file that inspects as ok', () => {
    const spec = dataFileSpec(VOICEFX_FILE)
    if (!spec) throw new Error('voicefx.json is not a listed data file')
    expect(inspectDataFile(spec,JSON.stringify(createDefaultVoiceFxFile())).state).toBe('ok')
  })
})

describe('voicefx engine client (in-process fake engine, no audio)', () => {
  it('handshakes, then reads devices and voices', async () => {
    const { e } = engine()
    await e.ensure()
    await waitFor(() => e.status().voices !== null, 2000, 'voices')
    const s = e.status()
    expect(s.phase).toBe('ready')
    expect(s.version).toBe('1.0.0-fake')
    expect(s.devices?.outputs).toEqual(FAKE_OUTPUTS)
    expect(s.voices?.map((v) => v.name)).toContain('Microsoft Tolga')
  })

  it('starts and stops, passes levels on, and refuses an unknown device with the engine reason', async () => {
    const { e, children } = engine()
    const levels: number[] = []
    e.on('level', (l) => levels.push(l))
    await expect(e.start('No such mic', FAKE_OUTPUTS[2] as string, { crackle: 35, bass: 40, monitorVolume: 30 })).rejects.toThrow(/was not found/)
    await e.start('Microphone (Fake USB Mic)', FAKE_OUTPUTS[2] as string, { crackle: 35, bass: 40, monitorVolume: 30 })
    expect(e.status().running).toBe(true)
    expect(children[0]?.received.find((m) => m['cmd'] === 'set')).toMatchObject({ crackle: 35, bass: 40, monitorVolume: 30 })
    await waitFor(() => levels.length > 0, 2000, 'a level')
    await e.set({ monitor: true })
    expect(e.status().monitoring).toBe(true)
    await e.stop()
    expect(e.status()).toMatchObject({ running: false, monitoring: false })
  })

  it('speak answers at once and reports the end', async () => {
    const { e } = engine({ speakMs: 50 })
    const spoken: (string | null)[] = []
    e.on('spoken', (err) => spoken.push(err))
    await e.speak({ text: 'merhaba', voice: null, rate: 0, output: null, hear: true })
    expect(e.status().speaking).toBe(true)
    await waitFor(() => spoken.length === 1, 2000, 'spoken')
    expect(spoken).toEqual([null])
    expect(e.status().speaking).toBe(false)
  })

  it('a wrong protocol is refused and not retried', async () => {
    const { e, children } = engine({ protocol: 9 })
    await expect(e.ensure()).rejects.toThrow(/protocol 9/)
    await waitFor(() => e.status().phase === 'failed', 2000, 'failed')
    expect(children).toHaveLength(1)
  })

  it('a silent engine times out', async () => {
    const { e } = engine({ silent: true }, { startupTimeoutMs: 100 })
    await expect(e.ensure()).rejects.toThrow(/did not answer "hello"/)
  })

  it('bad lines are logged and counted, never a crash', async () => {
    const { e, logs } = engine({ garbage: true })
    await e.ensure()
    await waitFor(() => e.protocolProblems >= 2, 2000, 'problems')
    expect(logs.some((l) => l.includes('protocol error'))).toBe(true)
    expect(e.status().phase).toBe('ready')
  })

  it('restarts a crashed engine and carries on where it was', async () => {
    const { e, children } = engine((n) => (n === 0 ? { crashOn: 'devices' } : {}))
    await e.ensure()
    await e.start('Microphone (Fake USB Mic)', FAKE_OUTPUTS[2] as string, { crackle: 1, bass: 1, monitorVolume: 1 }).catch(() => undefined)
    await waitFor(() => children.length === 2 && e.status().phase === 'ready', 3000, 'restart')
    expect(e.status().restarts).toBe(1)
  })

  it('gives up after the restart limit and says so', async () => {
    const { e, children } = engine({ crashOn: 'devices' })
    await e.ensure()
    await waitFor(() => e.status().phase === 'failed', 3000, 'failed')
    expect(children).toHaveLength(4)
    expect(e.status().error).toMatch(/stopped 4 times/)
  })

  it('ends only its own child when it will not quit', async () => {
    const killed: number[] = []
    const { e, children } = engine({ ignoreQuit: true }, { killTree: (pid) => killed.push(pid) })
    await e.ensure()
    const pid = children[0]?.pid as number
    // the fake ignores quit and the kill tree is a recorder: end it by hand once the tree kill was asked for
    const done = e.shutdown()
    await waitFor(() => killed.length === 1, 3000, 'kill')
    children[0]?.kill()
    await done
    expect(killed).toEqual([pid])
  })
})

function voiceService(over: Partial<VoiceFxDeps> = {}) {
  const dir = tempDir('vizor-vfx-')
  dirs.push(dir)
  const snaps: VoiceFxSnapshot[] = []
  const logs: string[] = []
  const registered = new Map<string, () => void>()
  let micRunning = false
  const deps: VoiceFxDeps = {
    filePath: path.join(dir, VOICEFX_FILE),
    safeMode: true,
    resourcesDir: path.join(dir, 'resources'),
    distPath: path.join(dir, 'dist', 'vizor-voice-engine.exe'),
    log: (l) => logs.push(l),
    hotkeysOff: null,
    registrar: {
      register: (a, cb) => {
        if (a === 'Alt+F9') return false
        registered.set(a, cb)
        return true
      },
      unregister: (a) => void registered.delete(a)
    },
    others: () => [{ name: 'the overlay hotkey', accelerator: 'CommandOrControl+Shift+O' }],
    micRunning: () => micRunning,
    push: (s) => snaps.push(s),
    pushLevel: () => undefined,
    engine: QUICK,
    ...over
  }
  const s = new VoiceFxService(deps)
  services.push(s)
  return { s, dir, snaps, logs, registered, setMic: (v: boolean) => (micRunning = v), file: deps.filePath }
}

describe('voicefx service', () => {
  it('safe mode uses the stand-in engine: no exe needed, nothing opened', async () => {
    const { s } = voiceService()
    s.subscribe(true)
    await waitFor(() => s.snapshot().devices !== null, 2000, 'devices')
    const snap = s.snapshot()
    expect(snap.safeMode).toBe(true)
    expect(snap.error).toBeNull()
    expect(snap.output).toBe('CABLE Input (VB-Audio Virtual C') // the cable, picked by itself
  })

  it('outside safe mode, a missing engine is said plainly with every place looked', async () => {
    const { s } = voiceService({ safeMode: false, exists: () => false })
    expect(s.snapshot().error).toMatch(/vizor-voice-engine\.exe\) was not found\. Looked in: .*resources.*engine.*; /)
    await expect(s.start()).rejects.toThrow(/was not found/)
  })

  it('refuses to start without a microphone, then starts with the cable as output', async () => {
    const { s } = voiceService()
    await expect(s.start()).rejects.toThrow('Choose the microphone and the output first.')
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    await s.start()
    expect(s.isRunning()).toBe(true)
    await s.stop()
    expect(s.isRunning()).toBe(false)
  })

  it('one writer on the cable: refused while the microphone engine runs', async () => {
    const { s, setMic } = voiceService()
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    setMic(true)
    await expect(s.start()).rejects.toThrow(/microphone engine is running and also sends to CABLE Input/)
    expect(s.snapshot().error).toMatch(/microphone engine is running/)
    setMic(false)
    await s.start()
    expect(s.isRunning()).toBe(true)
  })

  it('one writer on the cable: the microphone engine refuses while the voice changer runs', async () => {
    const dir = tempDir()
    dirs.push(dir)
    let spawned = 0
    const mic = new MicService({
      dataDir: dir,
      safeMode: true,
      resourcesDir: path.join(dir, 'resources'),
      homeDir: path.join(dir, 'home'),
      execPath: process.execPath,
      ownPids: new Set([process.pid]),
      log: () => undefined,
      listProcesses: () => Promise.resolve([]),
      processPaths: () => Promise.resolve(new Map()),
      pushState: () => undefined,
      pushMeters: () => undefined,
      browse: () => Promise.resolve(null),
      manager: FAST,
      spawn: () => {
        spawned += 1
        throw new Error('must not spawn')
      },
      cableBusy: () => 'The voice changer is running and also sends to CABLE Input.'
    })
    mic.saveApp({ enginePath: FAKE_ENGINE })
    services.push(mic)
    await expect(mic.start()).rejects.toThrow('The voice changer is running and also sends to CABLE Input.')
    expect(spawned).toBe(0)
  })

  it('text-to-speech and the voice changer never run together (both ways)', async () => {
    const { s } = voiceService()
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    await s.start()
    await expect(s.speak('merhaba')).rejects.toThrow('The voice changer and Speak do not run at the same time. Stop the voice changer first.')
    await s.stop()
    await s.speak('merhaba')
    expect(s.snapshot().speaking).toBe(true)
    await expect(s.start()).rejects.toThrow(/Speak is still playing/)
    await s.stopSpeaking()
    await waitFor(() => !s.snapshot().speaking, 2000, 'stopped speaking')
  })

  it('a saved voice that is not installed is an error, not a quiet swap', async () => {
    const { s } = voiceService()
    s.subscribe(true)
    await waitFor(() => s.snapshot().voices !== null, 2000, 'voices')
    await s.set({ ttsVoice: 'Microsoft Nobody' })
    await expect(s.speak('hi')).rejects.toThrow('The voice "Microsoft Nobody" is not installed on this PC. Choose another voice.')
  })

  it('settings and phrases are saved in voicefx.json (own version)', async () => {
    const { s, file } = voiceService()
    await s.set({ crackle: 10, bass: 90, ttsRate: 3, ttsHear: false })
    s.addPhrase('gg wp')
    s.addPhrase('gg wp')
    s.addPhrase('ben geldim')
    s.removePhrase('gg wp')
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved).toMatchObject({ version: 4, crackle: 10, bass: 90, ttsRate: 3, ttsHear: false, phrases: ['ben geldim'] }) // dfn: version 4
  })

  it('a broken file is not overwritten until "start fresh"', async () => {
    const dir = tempDir('vizor-vfx-')
    dirs.push(dir)
    const file = path.join(dir, VOICEFX_FILE)
    fs.writeFileSync(file, '{ not json')
    const { s } = voiceService({ filePath: file })
    expect(s.snapshot().loadError).toMatch(/not valid JSON/)
    await expect(s.set({ crackle: 5 })).rejects.toThrow(/left as it is/)
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json')
    s.resetBroken()
    expect(s.snapshot().loadError).toBeNull()
    expect(fs.readdirSync(dir).some((n) => n.startsWith('voicefx.json.broken-'))).toBe(true)
  })

  it('the hotkey: default registered, toggles, clashes and Windows refusals are explained', async () => {
    const { s, registered } = voiceService()
    s.applyHotkey()
    expect([...registered.keys()]).toEqual(['CommandOrControl+Shift+F6'])
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    registered.get('CommandOrControl+Shift+F6')?.()
    await waitFor(() => s.isRunning(), 2000, 'started by the key')
    registered.get('CommandOrControl+Shift+F6')?.()
    await waitFor(() => !s.isRunning(), 2000, 'stopped by the key')
    expect(() => s.setHotkey('Ctrl+Shift+O')).toThrow(/already used by the overlay hotkey/)
    s.setHotkey('Alt+F9')
    expect(s.snapshot().hotkeyProblem).toBe('Alt+F9 is already taken by another app; choose another key.')
    s.setHotkey(null)
    expect(registered.size).toBe(0)
    expect(s.ownHotkeysNamed()).toEqual([])
  })

  it('hotkeys off (safe mode) says why', () => {
    const { s, registered } = voiceService({ hotkeysOff: 'Safe mode: hotkeys are not registered.' })
    s.applyHotkey()
    expect(registered.size).toBe(0)
    expect(s.snapshot().hotkeyProblem).toBe('Safe mode: hotkeys are not registered.')
  })
})
