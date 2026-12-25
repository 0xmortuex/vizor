import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { EngineChild, LaunchSpec } from '../src/main/mic/engine-manager'
import { InputWatch } from '../src/main/mic/input-watch'
import { MicService, type MicServiceDeps } from '../src/main/mic/service'
import type { MicMeters } from '../src/shared/mic'
import { FAKE_ENGINE, FAST, tempDir, waitFor } from './fixtures/mic-helpers'

describe('InputWatch (fake clock)', () => {
  it('a live microphone is never flat, however long it runs', () => {
    const w = new InputWatch(10_000)
    w.reset(0)
    for (let i = 0; i < 2000; i++) expect(w.feed(-70 + (i % 7) * 0.3, i * 50).flat).toBe(false) // 100 s of room noise
  })

  it('says flat once when the level has not moved for the whole window, and live after enough changes', () => {
    const w = new InputWatch(10_000, 5)
    w.reset(0)
    let t = 0
    for (let i = 0; i < 6; i++) expect(w.feed(-40 - i, (t += 50))).toMatchObject({ flat: false })
    expect(w.feed(-50, (t += 50)).live).toBe(true)
    // frozen: the same value, 20 a second
    const flats: number[] = []
    for (let i = 0; i < 400; i++) if (w.feed(-50, (t += 50)).flat) flats.push(t)
    expect(flats).toHaveLength(1)
    expect(flats[0]).toBeGreaterThanOrEqual(10_000)
    expect(w.level).toBe(-50)
  })

  it('digital silence (-120) counts as flat; a reset starts counting again', () => {
    const w = new InputWatch(10_000)
    w.reset(0)
    expect(w.feed(-120, 0).flat).toBe(false)
    expect(w.feed(-120, 9_999).flat).toBe(false)
    expect(w.feed(-120, 10_000).flat).toBe(true)
    w.reset(10_000)
    expect(w.feed(-120, 15_000).flat).toBe(false)
    expect(w.feed(-120, 20_000).flat).toBe(true)
  })
})

// ---- the service against the fake engine --------------------------------------

const services: MicService[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

/** The fake engine with extra flags (see tests/fixtures/fake-mic-engine.mjs). */
const withFlags = (flags: string[]) => (spec: LaunchSpec): EngineChild =>
  spawn(spec.command, [spec.args[0] as string, ...flags, ...spec.args.slice(1)], {
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: spec.env
  }) as unknown as EngineChild

function service(flags: string[], over: Partial<MicServiceDeps> = {}) {
  const dir = tempDir()
  dirs.push(dir)
  const logs: string[] = []
  const meters: MicMeters[] = []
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
    pushMeters: (m) => meters.push(m),
    browse: () => Promise.resolve(null),
    manager: FAST,
    spawn: withFlags(flags),
    now: () => clock.now,
    autoStartRetryMs: 100,
    ...over
  })
  s.saveApp({ enginePath: FAKE_ENGINE, startProcessing: true })
  services.push(s)
  s.subscribe(true, 1) // only to collect the meters the test looks at
  return { s, logs, meters, clock }
}

/** The last n meters all carry the same input level: the fake input has died. */
async function waitForFrozen(meters: MicMeters[], n = 6): Promise<void> {
  await waitFor(() => meters.length >= n && new Set(meters.slice(-n).map((m) => m.mic_db)).size === 1, 5000, 'the input level to freeze')
}

const attempts = (logs: string[]): number => logs.filter((l) => l.startsWith('mic: still no sound from') && l.includes('; restart ')).length
const restarts = (logs: string[]) => logs.filter((l) => l.includes('restarting the microphone stream with a fresh device list')).length
/** A restart re-arms the watch on the first meter of the new stream: wait for it there, not for a fixed time (under load a restart outlasts any sleep, and a clock step taken before it re-arms is lost). */
async function rearmed(s: MicService, meters: MicMeters[]): Promise<void> {
  const n = meters.length
  await waitFor(() => s.snapshot().status.running && meters.length >= n + 3, 5000, 'meters from the restarted stream')
}

describe('a microphone that stops delivering sound while running', () => {
  it('boot: started at app start, Windows re-creates the headset under it; restarted once, visibly, and live again', async () => {
    const { s, logs, meters, clock } = service(['--input-dies-after', '400'])
    s.autoStart()
    await waitFor(() => s.snapshot().status.running, 5000, 'the start at app start')
    await waitFor(() => logs.some((l) => l.startsWith('mic: started at app start (input ')), 3000, 'the start logged')
    await waitForFrozen(meters)
    expect(s.snapshot().status.running).toBe(true) // the engine still says running: that is the bug
    expect(s.snapshot().status.notice).toBeNull()

    clock.now += 10_000 // the default window: ten seconds of an unchanged level
    await waitFor(() => logs.some((l) => l.includes('the microphone stream was restarted')), 5000, 'the restart')
    const said = logs.find((l) => l.includes('restarting the microphone stream with a fresh device list')) ?? ''
    expect(said).toContain('no sound from [Windows WASAPI] Mikrofon (SteelSeries Arctis Nova 5) for 10 s')
    expect(said).toMatch(/input level stuck at -?\d/)
    const notice = s.snapshot().status.notice ?? ''
    expect(notice).toContain('No sound came from [Windows WASAPI] Mikrofon (SteelSeries Arctis Nova 5) for 10 seconds')
    expect(s.snapshot().status.running).toBe(true)
    expect(s.snapshot().status.error).toBeNull()

    // live again: the level moves (the fake only recovers because the device list was refreshed)
    const before = meters.length
    await waitFor(() => meters.length > before + 8, 5000, 'meters after the restart')
    expect(new Set(meters.slice(before).map((m) => m.mic_db)).size).toBeGreaterThan(3)
    expect(restarts(logs)).toBe(1)

    // the note stays until the user presses Stop
    clock.now += 60_000
    await new Promise((r) => setTimeout(r, 200))
    expect(s.snapshot().status.notice).toBe(notice)
    await s.stop()
    expect(s.snapshot().status.notice).toBeNull()
  })

  it('Stop and Start by hand after the device was re-created works: Start re-scans first (the fake fails without it, as the real engine did on 2026-11-28)', async () => {
    const { s, meters } = service(['--input-dies-after', '300'], { noInputMs: 0 })
    await s.start()
    await waitForFrozen(meters)
    await s.stop()
    await s.start()
    expect(s.snapshot().status.running).toBe(true)
    const before = meters.length
    await waitFor(() => meters.length > before + 8, 5000, 'meters after the start')
    expect(new Set(meters.slice(before).map((m) => m.mic_db)).size).toBeGreaterThan(3) // live, not frozen
  })

  it('a dead input (digital silence): restarted after 10 s, then at growing gaps up to 5 minutes, at once when an audio device was removed, with a note', async () => {
    const { s, logs, meters, clock } = service(['--input-silent'])
    await s.start()
    await rearmed(s, meters)
    clock.now += 10_000
    await waitFor(() => logs.some((l) => l.includes('the microphone stream was restarted')), 5000, 'the first restart')
    expect(restarts(logs)).toBe(1)
    await rearmed(s, meters)
    clock.now += 20_000 // 20 s after the restart: too early for the second
    await rearmed(s, meters)
    expect(attempts(logs)).toBe(0)
    clock.now += 10_000 // 30 s after the first restart
    await waitFor(() => attempts(logs) === 1, 5000, 'the second restart')
    expect(s.snapshot().status.notice ?? '').toContain('Still no sound from')
    await rearmed(s, meters)
    clock.now += 30_000 // 30 s after the second: still too early
    await rearmed(s, meters)
    expect(attempts(logs)).toBe(1)
    clock.now += 30_000 // 60 s after the second
    await waitFor(() => attempts(logs) === 2, 5000, 'the third restart')
    expect(logs.some((l) => l.includes('restart 3, again in 120 s'))).toBe(true)
    await rearmed(s, meters)
    clock.now += 120_000
    await waitFor(() => attempts(logs) === 3, 5000, 'the fourth restart')
    expect(logs.some((l) => l.includes('restart 4, again in 300 s'))).toBe(true)
    await rearmed(s, meters)
    clock.now += 60_000 // well inside the 5 minutes
    await rearmed(s, meters)
    expect(attempts(logs)).toBe(3)
    s.audioDeviceRemoved()
    await waitFor(() => attempts(logs) === 4, 5000, 'the restart after the device was removed')
    expect(logs.some((l) => l.includes('restart 5, again in 60 s'))).toBe(true)
    await waitFor(() => s.snapshot().status.running, 5000, 'the microphone to run again') // the log line comes before the restart
  })

  it('Stop ends the restarts and starts the count again', async () => {
    const { s, logs, clock } = service(['--input-silent'])
    await s.start()
    await new Promise((r) => setTimeout(r, 150))
    clock.now += 10_000
    await waitFor(() => restarts(logs) === 1, 5000, 'the first restart')
    await s.stop()
    clock.now += 120_000
    await new Promise((r) => setTimeout(r, 200))
    expect(attempts(logs)).toBe(0)
    expect(s.snapshot().status.notice).toBeNull()
  })

  it('the restart cannot find the device yet (still re-enumerating): the error is shown and it starts once the device is back', async () => {
    // the headset is only listed once the test plugs it in (a file, not a clock: under load a timed plug-in
    // came before the restart); the start here is manual and the input dies at once
    const plug = path.join(tempDir(), 'headset-plugged-in')
    dirs.push(path.dirname(plug))
    const { s, logs, meters, clock } = service(['--input-dies-after', '50', '--input-when-file', plug])
    await s.set({ input_name: '[Windows WASAPI] Microphone (Fake USB Mic)' })
    await s.start()
    await waitForFrozen(meters)
    await s.set({ input_name: '[Windows WASAPI] Mikrofon (SteelSeries Arctis Nova 5)' }) // the headset, not listed yet
    clock.now += 10_000
    await waitFor(() => logs.some((l) => l.startsWith('mic: restart failed')), 5000, 'the failed restart')
    expect(s.snapshot().status.error).toContain('not found among input devices')
    expect(s.snapshot().status.notice).toContain('No sound came from')
    fs.writeFileSync(plug, '')
    await waitFor(() => s.snapshot().status.running, 8000, 'running once the headset is listed')
    expect(logs.some((l) => l.includes('the devices are there now'))).toBe(true)
    await waitFor(() => s.snapshot().status.error === null, 3000, 'the error to clear')
  })

  it('noInputMs 0 turns the check off', async () => {
    const { s, logs, meters, clock } = service(['--input-dies-after', '100'], { noInputMs: 0 })
    await s.start()
    await waitForFrozen(meters)
    clock.now += 60_000
    await new Promise((r) => setTimeout(r, 200))
    expect(restarts(logs)).toBe(0)
    expect(s.snapshot().status.notice).toBeNull()
  })
})
