/**
 * mate: Clean up teammates: noise suppression on what you hear from Discord (vizor-voice-engine 1.5.0,
 * feature "incoming"). The pure cable detection, the protocol's "incoming" event, the service with the
 * in-process fake engine (no audio device is opened, nothing is played) and the auto-picks of the
 * microphone's cable, which must never take the second cable.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { FAKE_CABLE_A, FAKE_CABLE_B, FAKE_HIFI, FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { parseVoiceFxLine } from '../src/main/voicefx/protocol'
import { TeammatesService, type TeammatesDeps } from '../src/main/teammates/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { detectTeammateCables, isVirtualOutput, realOutputs, TEAMMATES_FILE, teammatesSetup, type TeammatesSnapshot } from '../src/shared/teammates'
import { resolveVoiceFxOutput, voiceFxHasCable } from '../src/shared/voicefx'
import { findCableDevice, isSecondCableLabel } from '../src/shared/sound-devices'
import { tempDir, waitFor } from './fixtures/mic-helpers'

const MIC_CABLE_PLAY = 'CABLE Input (VB-Audio Virtual Cable)'
const MIC_CABLE_REC = 'CABLE Output (VB-Audio Virtual Cable)'
const HEADPHONES = 'Headphones (Realtek(R) Audio)'

// ---- detection (pure) ------------------------------------------------------------------------------

describe('detectTeammateCables', () => {
  it('finds Hi-Fi Cable and the A+B pack with both ends, Hi-Fi first, and never the microphone cable', () => {
    const inputs = ['Microphone (USB)', MIC_CABLE_REC, FAKE_CABLE_B.recording, FAKE_CABLE_A.recording, FAKE_HIFI.recording]
    const outputs = [HEADPHONES, MIC_CABLE_PLAY, FAKE_CABLE_A.playback, FAKE_HIFI.playback, FAKE_CABLE_B.playback]
    expect(detectTeammateCables(inputs, outputs)).toEqual([
      { kind: 'hifi', ...FAKE_HIFI },
      { kind: 'cable-a', ...FAKE_CABLE_A },
      { kind: 'cable-b', ...FAKE_CABLE_B }
    ])
  })

  it('needs the recording end; a playback end alone is no candidate; the WASAPI prefix is ignored', () => {
    expect(detectTeammateCables([], [FAKE_HIFI.playback])).toEqual([])
    expect(detectTeammateCables(['[Windows WASAPI] ' + FAKE_HIFI.recording], [])).toEqual([{ kind: 'hifi', recording: '[Windows WASAPI] ' + FAKE_HIFI.recording, playback: null }])
  })

  it('finds nothing with only the normal VB-Cable', () => {
    expect(detectTeammateCables([MIC_CABLE_REC], [MIC_CABLE_PLAY])).toEqual([])
  })
})

describe('outputs', () => {
  it('never plays to a virtual cable or the Sound Mapper', () => {
    for (const n of [MIC_CABLE_PLAY, FAKE_HIFI.playback, FAKE_CABLE_A.playback, 'Microsoft Sound Mapper - Output']) expect(isVirtualOutput(n), n).toBe(true)
    for (const n of [HEADPHONES, 'Speakers (2- USB Audio)', 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)']) expect(isVirtualOutput(n), n).toBe(false)
    expect(realOutputs([MIC_CABLE_PLAY, HEADPHONES, FAKE_HIFI.playback])).toEqual([HEADPHONES])
  })
})

describe('teammatesSetup', () => {
  const devices = { inputs: [MIC_CABLE_REC, FAKE_HIFI.recording, FAKE_CABLE_A.recording], outputs: [MIC_CABLE_PLAY, FAKE_HIFI.playback, HEADPHONES, 'Speakers (USB)'], defaultOutput: HEADPHONES }
  const auto = { inputName: null, outputName: null }

  it('ready: the first second cable and the Windows default output', () => {
    const s = teammatesSetup(devices, auto)
    expect(s).toMatchObject({ state: 'ready', cable: { kind: 'hifi', recording: FAKE_HIFI.recording }, output: HEADPHONES, missing: null })
    expect(s.outputs).toEqual([HEADPHONES, 'Speakers (USB)'])
  })

  it('a default output that is a cable is skipped for the first real one', () => {
    expect(teammatesSetup({ ...devices, defaultOutput: FAKE_HIFI.playback }, auto).output).toBe(HEADPHONES)
    expect(teammatesSetup({ ...devices, defaultOutput: null }, auto).output).toBe(HEADPHONES)
  })

  it('the saved devices win; a saved one that is gone is reported, never replaced', () => {
    expect(teammatesSetup(devices, { inputName: FAKE_CABLE_A.recording, outputName: 'Speakers (USB)' })).toMatchObject({ state: 'ready', cable: { kind: 'cable-a' }, output: 'Speakers (USB)' })
    expect(teammatesSetup(devices, { inputName: FAKE_CABLE_B.recording, outputName: null })).toMatchObject({ state: 'cableMissing', missing: FAKE_CABLE_B.recording, cable: null })
    expect(teammatesSetup(devices, { inputName: null, outputName: 'Gone (USB)' })).toMatchObject({ state: 'outputMissing', missing: 'Gone (USB)' })
  })

  it('unknown before the list, noCable without a second cable, noOutput without a real output', () => {
    expect(teammatesSetup(null, auto).state).toBe('unknown')
    expect(teammatesSetup({ inputs: [MIC_CABLE_REC], outputs: [HEADPHONES], defaultOutput: HEADPHONES }, auto).state).toBe('noCable')
    expect(teammatesSetup({ inputs: [FAKE_HIFI.recording], outputs: [FAKE_HIFI.playback, MIC_CABLE_PLAY], defaultOutput: null }, auto).state).toBe('noOutput')
  })
})

describe("the microphone's cable is never the second cable", () => {
  it('auto-picks skip Hi-Fi Cable and CABLE-A even when Windows lists them first', () => {
    expect(isSecondCableLabel(FAKE_HIFI.playback) && isSecondCableLabel(FAKE_CABLE_A.playback) && !isSecondCableLabel(MIC_CABLE_PLAY)).toBe(true)
    expect(resolveVoiceFxOutput(null, [FAKE_HIFI.playback, MIC_CABLE_PLAY])).toBe(MIC_CABLE_PLAY)
    expect(resolveVoiceFxOutput(null, [FAKE_HIFI.playback, HEADPHONES])).toBeNull()
    expect(resolveVoiceFxOutput(FAKE_HIFI.playback, [FAKE_HIFI.playback])).toBe(FAKE_HIFI.playback) // a choice by hand is kept
    expect(voiceFxHasCable([FAKE_HIFI.playback, HEADPHONES])).toBe(false)
    expect(findCableDevice([{ deviceId: 'h', label: FAKE_HIFI.playback }, { deviceId: 'c', label: MIC_CABLE_PLAY }])?.deviceId).toBe('c')
    expect(findCableDevice([{ deviceId: 'h', label: FAKE_HIFI.playback }])).toBeNull()
  })
})

// ---- the protocol ------------------------------------------------------------------------------------

describe('the "incoming" event', () => {
  const ok = { event: 'incoming', id: 3, running: true, input: FAKE_HIFI.recording, output: HEADPHONES, suppressor: 'rnnoise', attenLimit: 100, error: null, level: 0.4, stats: { rate: 48000, blockMs: 10, procMsAvg: 0.4, procMsMax: 0.8, loadPercent: 4, delayMs: 10, streamLatencyMs: null, measuredMs: 21.3, addedMs: 31.3, underruns: 0, loadMs: null, inputOverflows: 0, outputUnderflows: 1 } }

  it('parses the engine 1.5.0 event', () => {
    const r = parseVoiceFxLine(JSON.stringify(ok))
    expect(r.ok && r.event).toMatchObject({ event: 'incoming', id: 3, running: true, suppressor: 'rnnoise', level: 0.4, stats: { addedMs: 31.3, measuredMs: 21.3, outputUnderflows: 1 } })
  })

  it('refuses a bad shape as a problem, never an exception', () => {
    expect(parseVoiceFxLine(JSON.stringify({ ...ok, suppressor: 'strong' })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...ok, running: 'yes' })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...ok, stats: { ...ok.stats, delayMs: 'x' } })).ok).toBe(false)
    expect(parseVoiceFxLine(JSON.stringify({ ...ok, stats: undefined })).ok).toBe(false)
  })

  it('the IPC arguments are checked', () => {
    expect(validateIpcArgs('teammates:set', [{ suppressor: 'deepfilter', outputName: null }])).toEqual([{ suppressor: 'deepfilter', outputName: null }])
    expect(() => validateIpcArgs('teammates:set', [{ suppressor: 'strong' }])).toThrow()
    expect(() => validateIpcArgs('teammates:set', [{ enabled: true }])).toThrow()
    expect(() => validateIpcArgs('teammates:setEnabled', ['yes'])).toThrow()
  })
})

// ---- the service with the fake engine ---------------------------------------------------------------

const services: TeammatesService[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function service(fake: FakeVoiceFxOptions = { teammateCable: 'hifi' }, file?: object) {
  const dir = tempDir('vizor-mate-')
  dirs.push(dir)
  const filePath = path.join(dir, TEAMMATES_FILE)
  if (file) fs.writeFileSync(filePath, JSON.stringify({ version: 1, enabled: false, suppressor: 'rnnoise', inputName: null, outputName: null, ...file }))
  const children: FakeVoiceFxChild[] = []
  const pushed: TeammatesSnapshot[] = []
  const logs: string[] = []
  const deps: TeammatesDeps = {
    filePath,
    safeMode: false,
    launch: () => ({ command: 'vizor-voice-engine.exe', args: [] }),
    log: (l) => logs.push(l),
    push: (s) => pushed.push(s),
    pollMs: 20,
    engine: { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null },
    spawn: () => {
      const c = new FakeVoiceFxChild(fake)
      children.push(c)
      return c
    }
  }
  const s = new TeammatesService(deps)
  services.push(s)
  return { s, children, filePath, pushed, logs }
}

const cmds = (c: FakeVoiceFxChild | undefined, cmd: string): Record<string, unknown>[] => (c?.received ?? []).filter((m) => m['cmd'] === cmd)
const saved = (p: string): Record<string, unknown> => JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>

async function opened(s: TeammatesService): Promise<void> {
  s.subscribe(true)
  await waitFor(() => s.snapshot().setup.state !== 'unknown', 2000, 'devices')
}

describe('TeammatesService', () => {
  it('opening the card starts its own engine (no voice list) and finds the cable', async () => {
    const { s, children } = service()
    await opened(s)
    const snap = s.snapshot()
    expect(snap).toMatchObject({ supported: true, running: false, setup: { state: 'ready', cable: { kind: 'hifi' }, output: 'Speakers (Fake)' } })
    expect(cmds(children[0], 'voices')).toEqual([])
    expect(cmds(children[0], 'start')).toEqual([]) // never the voice changer's pipeline
  })

  it('on: starts cable -> Standard -> the default output, then saves it; off: stops and saves', async () => {
    const { s, children, filePath } = service()
    await opened(s)
    const snap = await s.setEnabled(true)
    expect(cmds(children[0], 'incomingStart')).toEqual([expect.objectContaining({ input: FAKE_HIFI.recording, output: 'Speakers (Fake)', suppressor: 'rnnoise' })])
    expect(snap.running).toBe(true)
    expect(snap.engine?.stats.addedMs).toBeCloseTo(31.3)
    expect(saved(filePath)['enabled']).toBe(true)
    const off = await s.setEnabled(false)
    expect(off.running).toBe(false)
    expect(cmds(children[0], 'incomingStop')).toHaveLength(1)
    expect(saved(filePath)['enabled']).toBe(false)
  })

  it('without a second cable: refused with what to install, nothing started, not saved as on', async () => {
    const { s, children, filePath } = service({ teammateCable: 'none' })
    await opened(s)
    expect(s.snapshot().setup.state).toBe('noCable')
    await expect(s.setEnabled(true)).rejects.toThrow(/Hi-Fi Cable.*A\+B/)
    expect(cmds(children[0], 'incomingStart')).toEqual([])
    expect(fs.existsSync(filePath) ? saved(filePath)['enabled'] : false).toBe(false)
    expect(s.snapshot().error).toMatch(/second virtual cable/)
  })

  it('a saved cable that is gone is reported, not replaced by another', async () => {
    const { s, children } = service({ teammateCable: 'ab' }, { inputName: FAKE_HIFI.recording })
    await opened(s)
    await expect(s.setEnabled(true)).rejects.toThrow(/is not listed by Windows any more/)
    expect(cmds(children[0], 'incomingStart')).toEqual([])
  })

  it('the suppressor changes live; new devices restart the path with them', async () => {
    const { s, children } = service({ teammateCable: 'ab' })
    await opened(s)
    await s.setEnabled(true)
    await s.set({ suppressor: 'deepfilter' })
    expect(cmds(children[0], 'incomingSet')).toEqual([expect.objectContaining({ suppressor: 'deepfilter' })])
    expect(s.snapshot().engine?.suppressor).toBe('deepfilter')
    await s.set({ inputName: FAKE_CABLE_B.recording, outputName: 'Speakers (Fake)' })
    expect(cmds(children[0], 'incomingStart').at(-1)).toMatchObject({ input: FAKE_CABLE_B.recording, suppressor: 'deepfilter' })
  })

  it('an engine older than 1.5.0 is refused with its version', async () => {
    const { s, children } = service({ teammateCable: 'hifi', version: '1.4.0', features: ['effects', 'preview', 'stats', 'latency', 'noise', 'deepfilter'] })
    await opened(s)
    expect(s.snapshot().supported).toBe(false)
    await expect(s.setEnabled(true)).rejects.toThrow(/needs voice engine 1\.5\.0.*1\.4\.0/)
    expect(cmds(children[0], 'incomingStart')).toEqual([])
  })

  it('Strong without its DLL is refused with the reason, never swapped for Standard', async () => {
    const { s, children } = service({ teammateCable: 'hifi', deepfilterError: 'deep_filter_ladspa.dll was not found' })
    await opened(s)
    await expect(s.set({ suppressor: 'deepfilter' })).rejects.toThrow(/deep_filter_ladspa\.dll was not found/)
    expect(s.snapshot().file.suppressor).toBe('rnnoise')
    expect(cmds(children[0], 'incomingSet')).toEqual([])
  })

  it('carries on at app start when it was on; a failure is shown and it stays on', async () => {
    const a = service({ teammateCable: 'hifi' }, { enabled: true, suppressor: 'off' })
    await a.s.init()
    expect(cmds(a.children[0], 'incomingStart')).toEqual([expect.objectContaining({ suppressor: 'off' })])
    expect(a.s.isRunning()).toBe(true)
    const b = service({ teammateCable: 'none' }, { enabled: true })
    await b.s.init()
    expect(b.s.isRunning()).toBe(false)
    expect(b.s.snapshot().error).toMatch(/did not start with Vizor/)
    expect(saved(b.filePath)['enabled']).toBe(true)
  })

  it('starts after a reset when the file turned out fine and was on', async () => {
    const { s, filePath } = service({ teammateCable: 'hifi' }, { enabled: 'damaged' })
    await s.init()
    expect(s.isRunning()).toBe(false)
    fs.writeFileSync(filePath, JSON.stringify({ version: 1, enabled: true, suppressor: 'off', inputName: null, outputName: null }))
    expect((await s.resetBroken()).loadError).toBeNull()
    expect(s.isRunning()).toBe(true)
  })

  it('a stream that dies by itself is shown with the reason', async () => {
    const { s, children } = service()
    await opened(s)
    await s.setEnabled(true)
    children[0]?.dropIncoming()
    await waitFor(() => !s.isRunning(), 2000, 'stopped')
    expect(s.snapshot().error).toMatch(/stopped by itself/)
  })

  it('an engine crash restarts its process and the path with the same devices', async () => {
    const { s, children } = service()
    await opened(s)
    await s.setEnabled(true)
    children[0]?.kill()
    await waitFor(() => children.length === 2 && cmds(children[1], 'incomingStart').length === 1, 3000, 'restarted')
    expect(cmds(children[1], 'incomingStart')[0]).toMatchObject({ input: FAKE_HIFI.recording, output: 'Speakers (Fake)' })
    await waitFor(() => s.isRunning(), 2000, 'running again')
  })

  it('reads the level and latency while the card is open and the path runs', async () => {
    const { s, children } = service()
    await opened(s)
    await s.setEnabled(true)
    await waitFor(() => cmds(children[0], 'incomingStatus').length >= 2, 2000, 'polled')
    s.subscribe(false)
    const n = cmds(children[0], 'incomingStatus').length
    await new Promise((r) => setTimeout(r, 80))
    expect(cmds(children[0], 'incomingStatus').length).toBeLessThanOrEqual(n + 1)
  })
})
