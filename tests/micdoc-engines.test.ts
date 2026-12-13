/**
 * micdoc in the two engines: the voice changer refuses a microphone that records its own cable, and both
 * the voice changer and the microphone engine say a PortAudio open failure in plain words, log the raw text
 * and hand the mic to the micdoc check. Run against the fake engines; no audio device is opened.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import type { VoiceFxEngineOptions } from '../src/main/voicefx/engine'
import { FAKE_OUTPUTS, FakeVoiceFxChild, type FakeVoiceFxOptions } from '../src/main/voicefx/fake'
import { VoiceFxService, type VoiceFxDeps } from '../src/main/voicefx/service'
import { MicService } from '../src/main/mic/service'
import type { EngineChild, LaunchSpec } from '../src/main/mic/engine-manager'
import { setMainLanguage } from '../src/main/i18n'
import { VOICEFX_FILE } from '../src/shared/voicefx'
import { FAKE_ENGINE, FAST, tempDir, waitFor } from './fixtures/mic-helpers'

const QUICK: Partial<VoiceFxEngineOptions> = { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null }
const CABLE_OUT = 'CABLE Output (VB-Audio Virtual Cable)'
const ARCTIS = 'Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)'
const RAW_9999 = `Windows did not open the microphone "${ARCTIS}" (Error opening InputStream: Unanticipated host error [PaErrorCode -9999]: 'Windows WDM-KS error' [Windows WDM-KS error 0]). If Windows asked whether vizor-voice-engine may use the microphone, allow it`

type Trouble = { kind: string; device: string; detail: string } | null

const stops: (() => Promise<unknown>)[] = []
const dirs: string[] = []
afterEach(async () => {
  setMainLanguage('en')
  for (const s of stops.splice(0)) await s()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function voiceFx(fake: FakeVoiceFxOptions) {
  const dir = tempDir('vizor-micdoc-vfx-')
  dirs.push(dir)
  const logs: string[] = []
  const troubles: Trouble[] = []
  const deps: VoiceFxDeps = {
    filePath: path.join(dir, VOICEFX_FILE),
    safeMode: true,
    resourcesDir: path.join(dir, 'resources'),
    distPath: path.join(dir, 'dist', 'vizor-voice-engine.exe'),
    log: (l) => logs.push(l),
    hotkeysOff: 'safe mode',
    registrar: { register: () => true, unregister: () => undefined },
    others: () => [],
    micRunning: () => false,
    inputTrouble: (p) => troubles.push(p),
    push: () => undefined,
    pushLevel: () => undefined,
    spawn: () => new FakeVoiceFxChild(fake),
    engine: QUICK
  }
  const s = new VoiceFxService(deps)
  stops.push(() => s.shutdown())
  return { s, logs, troubles }
}

describe('the voice changer', () => {
  it('refuses the recording end of the cable it plays into, with the reason and what to pick; the engine is never asked', async () => {
    const { s, logs, troubles } = voiceFx({ extraInputs: [CABLE_OUT] })
    s.subscribe(true, 1)
    await waitFor(() => s.snapshot().devices !== null, 3000, 'devices')
    await s.set({ inputName: CABLE_OUT }) // the output stays automatic: the cable
    await expect(s.start()).rejects.toThrow(`The voice changer did not start: the microphone "${CABLE_OUT}" is the recording end of "CABLE Input (VB-Audio Virtual C`)
    expect(s.snapshot().error).toContain('Choose your real microphone')
    expect(s.snapshot().running).toBe(false)
    expect(s.snapshot().output).toBeNull() // the automatic output never is the looping cable
    expect(logs.some((l) => l.includes('(a loop)'))).toBe(true)
    expect(troubles).toEqual([]) // not a Windows problem
    // the same with the output chosen by hand
    const cable = FAKE_OUTPUTS.find((o) => o.startsWith('CABLE Input')) ?? ''
    await s.set({ outputName: cable })
    await expect(s.start()).rejects.toThrow('loop')
    // a real microphone starts
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    await s.start()
    expect(s.snapshot().running).toBe(true)
    expect(troubles).toEqual([null])
  })

  it('a microphone Windows will not open: plain words to the person, the raw text in the log and to the micdoc check', async () => {
    const { s, logs, troubles } = voiceFx({ startError: RAW_9999 })
    s.subscribe(true, 1)
    await waitFor(() => s.snapshot().devices !== null, 3000, 'devices')
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    const err = await s.start().then(
      () => null,
      (e: unknown) => e as Error
    )
    expect(err?.message).toBe('Windows refused to open the microphone "Microphone (Fake USB Mic)" for Vizor. Other apps are usually refused too: this is a problem in Windows audio for that microphone, not a Vizor setting. See the notice at the top of the Audio page for what was found and what to do.')
    expect(err?.message).not.toMatch(/PaErrorCode|WDM-KS/)
    expect(s.snapshot().error).toBe(err?.message)
    expect(logs.some((l) => l.startsWith('voicefx: start failed: ') && l.includes('PaErrorCode -9999'))).toBe(true)
    expect(troubles).toEqual([{ kind: 'openFailed', device: 'Microphone (Fake USB Mic)', detail: RAW_9999 }])
  })

  it('any other start error is shown as it was', async () => {
    const { s, troubles } = voiceFx({ startError: 'text that is not a PortAudio failure' })
    s.subscribe(true, 1)
    await waitFor(() => s.snapshot().devices !== null, 3000, 'devices')
    await s.set({ inputName: 'Microphone (Fake USB Mic)' })
    await expect(s.start()).rejects.toThrow('text that is not a PortAudio failure')
    expect(troubles).toEqual([])
  })
})

const withFlags =
  (flags: string[]) =>
  (spec: LaunchSpec): EngineChild =>
    spawn(spec.command, [spec.args[0] as string, ...flags, ...spec.args.slice(1)], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: spec.env }) as unknown as EngineChild

function mic(flags: string[]) {
  const dir = tempDir()
  dirs.push(dir)
  const logs: string[] = []
  const troubles: Trouble[] = []
  const clock = { now: 1_000_000 }
  const s = new MicService({
    dataDir: dir,
    safeMode: true,
    resourcesDir: path.join(dir, 'resources'),
    homeDir: path.join(dir, 'home'),
    execPath: process.execPath,
    ownPids: new Set([process.pid]),
    log: (l) => logs.push(l),
    listProcesses: () => Promise.resolve([]),
    processPaths: () => Promise.resolve(new Map()),
    pushState: () => undefined,
    pushMeters: () => undefined,
    browse: () => Promise.resolve(null),
    manager: FAST,
    spawn: withFlags(flags),
    now: () => clock.now,
    inputTrouble: (p) => troubles.push(p)
  })
  s.saveApp({ enginePath: FAKE_ENGINE })
  stops.push(() => s.shutdown())
  return { s, logs, troubles, clock }
}

describe('the microphone engine', () => {
  it('an open failure: plain words, the raw text in the log, the mic handed to the check', async () => {
    const { s, logs, troubles } = mic(['--open-fails'])
    const err = await s.start().then(
      () => null,
      (e: unknown) => e as Error
    )
    const input = s.snapshot().settings.input_name ?? ''
    expect(err?.message).toContain('Windows refused to open the microphone "')
    expect(err?.message).not.toMatch(/PaErrorCode|WDM-KS/)
    expect(logs.some((l) => l.startsWith('mic: start failed: ') && l.includes('PaErrorCode -9996'))).toBe(true)
    expect(troubles).toEqual([{ kind: 'openFailed', device: input, detail: expect.stringContaining('PaErrorCode -9996') as unknown as string }])
    expect(s.status().error ?? '').not.toMatch(/PaErrorCode/) // the engine's own error text is said plainly too
  })

  it('a dead input that the first restart did not bring back is handed to the check once; sound coming back clears it', async () => {
    const { s, logs, troubles, clock } = mic(['--input-silent'])
    s.subscribe(true, 1)
    await s.start()
    expect(troubles).toEqual([null]) // the mic opened
    await new Promise((r) => setTimeout(r, 150))
    clock.now += 10_000
    await waitFor(() => logs.some((l) => l.includes('restarting the microphone stream with a fresh device list')), 5000, 'the first restart')
    await new Promise((r) => setTimeout(r, 150))
    expect(troubles.filter((x) => x !== null)).toEqual([])
    clock.now += 30_000
    await waitFor(() => troubles.some((x) => x?.kind === 'silent'), 5000, 'the report')
    const silent = troubles.find((x) => x?.kind === 'silent')
    expect(silent?.detail).toMatch(/input level stuck at -120 dB after 1 restart/)
    await new Promise((r) => setTimeout(r, 300)) // the second restart finishes and its watch starts
    clock.now += 60_000
    await waitFor(() => logs.some((l) => l.includes('restart 3, again in 60 s')), 5000, 'the third restart')
    expect(troubles.filter((x) => x?.kind === 'silent')).toHaveLength(1)
  })
})
