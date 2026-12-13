// micstart: every start re-scans the engine's devices first, looks the chosen ones up by name, and
// retries a PaErrorCode -9993 once after another re-scan. Run against the fake engine
// (tests/fixtures/fake-mic-engine.mjs); no real audio device is touched.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { EngineChild, LaunchSpec } from '../src/main/mic/engine-manager'
import { MicDeviceMissingError, MicService, type MicServiceDeps } from '../src/main/mic/service'
import { setMainLanguage } from '../src/main/i18n'
import type { MicMeters } from '../src/shared/mic'
import { FAKE_ENGINE, FAST, tempDir, waitFor } from './fixtures/mic-helpers'

const HEADSET = '[Windows WASAPI] Mikrofon (SteelSeries Arctis Nova 5)'
const USB_MIC = '[Windows WASAPI] Microphone (Fake USB Mic)'
const CABLE = '[Windows WASAPI] CABLE Input (VB-Audio Virtual Cable)'

const services: MicService[] = []
const dirs: string[] = []
afterEach(async () => {
  setMainLanguage('en')
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const withFlags = (flags: string[]) => (spec: LaunchSpec): EngineChild =>
  spawn(spec.command, [spec.args[0] as string, '--trace-commands', ...flags, ...spec.args.slice(1)], {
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
    noInputMs: 0, // the automatic restart stays out of the way: these tests are about Start
    ...over
  })
  s.saveApp({ enginePath: FAKE_ENGINE })
  services.push(s)
  /** The commands the fake engine received, in order ("devices refresh", "start", ...). */
  const trace = () => logs.filter((l) => l.startsWith('mic engine stderr: cmd: ')).map((l) => l.slice('mic engine stderr: cmd: '.length))
  return { s, logs, meters, trace }
}

/** The commands from the last "stop" on (or all, when there was none). */
const afterStop = (cmds: string[]): string[] => cmds.slice(cmds.lastIndexOf('stop') + 1)

async function waitForFrozen(meters: MicMeters[], n = 6): Promise<void> {
  await waitFor(() => meters.length >= n && new Set(meters.slice(-n).map((m) => m.mic_db)).size === 1, 5000, 'the input level to freeze')
}

/** Start, let Windows re-create the headset under the open stream, then Stop: the engine's list is now stale. */
async function staleAfterReconnect(flags: string[] = []) {
  const ctx = service(['--input-dies-after', '200', ...flags])
  ctx.s.subscribe(true, 1)
  await ctx.s.start()
  await waitForFrozen(ctx.meters)
  await ctx.s.stop()
  return ctx
}

describe('Start after the USB headset was re-created by Windows', () => {
  it('the fake engine fails a start on the stale list (as the real one did on 2026-11-28)', async () => {
    const { s } = await staleAfterReconnect()
    await expect(s.manager.start()).rejects.toThrow('PaErrorCode -9993') // the engine alone, without the service's re-scan
  })

  it('Start re-scans the devices first and then starts on a live input', async () => {
    const { s, meters, trace, logs } = await staleAfterReconnect()
    await s.start()
    expect(s.snapshot().status.running).toBe(true)
    expect(s.snapshot().status.error).toBeNull()
    await waitFor(() => afterStop(trace()).includes('start'), 3000, 'the start in the trace')
    expect(afterStop(trace())).toEqual(['devices refresh', 'start'])
    const before = meters.length
    await waitFor(() => meters.length > before + 8, 5000, 'meters after the start')
    expect(new Set(meters.slice(before).map((m) => m.mic_db)).size).toBeGreaterThan(3) // live, not frozen
    expect(logs.some((l) => l.includes('trying once more'))).toBe(false) // no retry was needed
  })

  it('the tray Start does the same', async () => {
    const { s } = await staleAfterReconnect()
    const item = s.trayItems().find((i) => typeof i.click === 'function' && i.label === 'Start microphone processing')
    expect(item).toBeDefined()
    ;(item?.click as () => void)()
    await waitFor(() => s.snapshot().status.running, 5000, 'running after the tray Start')
    expect(s.snapshot().status.error).toBeNull()
  })

  it('a -9993 that still comes is retried once after another re-scan, and logged', async () => {
    const { s, logs, trace } = service(['--recreated-on-start', '1'])
    await s.start()
    expect(s.snapshot().status.running).toBe(true)
    await waitFor(() => trace().filter((c) => c === 'start').length === 2, 3000, 'both starts in the trace')
    expect(trace().filter((c) => c === 'devices refresh' || c === 'start')).toEqual(['devices refresh', 'start', 'devices refresh', 'start'])
    expect(logs.some((l) => l.startsWith('mic: start failed with PaErrorCode -9993') && l.includes('trying once more'))).toBe(true)
    expect(logs).toContain('mic: started on the second try, after a device refresh')
    await waitFor(() => s.snapshot().status.error === null, 3000, 'the first failure to clear')
  })

  it('only once: a second -9993 is shown and not retried again', async () => {
    const { s, logs, trace } = service(['--recreated-on-start', '5'])
    await expect(s.start()).rejects.toThrow('Illegal combination of I/O devices')
    expect(s.snapshot().status.running).toBe(false)
    await new Promise((r) => setTimeout(r, 150))
    expect(trace().filter((c) => c === 'start')).toHaveLength(2)
    expect(logs.some((l) => l.startsWith('mic: the second start after a device refresh failed too'))).toBe(true)
  })
})

describe('Start when a chosen device is not there', () => {
  it('names the missing microphone, does not start, and switches to nothing by itself', async () => {
    const { s, logs, trace } = service(['--input-after', '600000']) // the headset stays unplugged
    await s.set({ input_name: HEADSET })
    const err = await s.start().then(
      () => null,
      (e: unknown) => e
    )
    expect(err).toBeInstanceOf(MicDeviceMissingError)
    expect((err as Error).message).toBe(
      `The microphone "${HEADSET}" is not connected right now, so the microphone did not start. Plug it in and press Start again, or pick another microphone on the Audio page.`
    )
    const st = s.snapshot()
    expect(st.status.running).toBe(false)
    expect(st.status.missingDevice).toEqual({ role: 'input', name: HEADSET })
    expect(st.settings.input_name).toBe(HEADSET) // not replaced by the microphone that is there
    expect(st.status.devices?.inputs).toEqual([USB_MIC]) // the fresh list, for the picker
    expect(trace()).not.toContain('start') // the engine was never asked
    expect(logs.some((l) => l.includes(`the chosen input device "${HEADSET}" is not in the refreshed device list`))).toBe(true)

    // the user picks another one: the note goes away and Start works
    await s.set({ input_name: USB_MIC })
    expect(s.snapshot().status.missingDevice).toBeNull()
    await s.start()
    expect(s.snapshot().status.running).toBe(true)
  })

  it('names a missing "Send to" device', async () => {
    const { s } = service(['--no-cable'])
    await s.set({ output_name: CABLE })
    await expect(s.start()).rejects.toThrow(`"Send to" device "${CABLE}" is not there right now`)
    expect(s.snapshot().status.missingDevice).toEqual({ role: 'output', name: CABLE })
    await s.stop() // Stop clears the note
    expect(s.snapshot().status.missingDevice).toBeNull()
  })

  it('from the tray: logged and shown as the missing device, not as a second generic problem', async () => {
    const { s, logs } = service(['--input-after', '600000'])
    await s.set({ input_name: HEADSET })
    const item = s.trayItems().find((i) => typeof i.click === 'function' && i.label === 'Start microphone processing')
    ;(item?.click as () => void)()
    await waitFor(() => s.snapshot().status.missingDevice !== null, 5000, 'the missing device')
    expect(s.snapshot().status.missingDevice).toEqual({ role: 'input', name: HEADSET })
    expect(s.snapshot().status.error).toBeNull()
    expect(logs.some((l) => l.startsWith('mic: start failed: The microphone "'))).toBe(true)
  })

  it('in Turkish', async () => {
    setMainLanguage('tr')
    const { s } = service(['--input-after', '600000'])
    await s.set({ input_name: HEADSET })
    await expect(s.start()).rejects.toThrow(`"${HEADSET}" mikrofonu şu anda bağlı değil`)
  })
})
