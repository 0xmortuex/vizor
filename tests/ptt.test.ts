/**
 * ptt: push to talk, with fakes only. The recording devices are in memory (MemoryCaptureBackend), the key
 * is a set of pressed virtual keys, the controller is FakePadSource and the clock is vitest's: no real
 * device, key or controller is ever touched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PttService } from '../src/main/ptt/service'
import { MemoryCaptureBackend } from '../src/main/ptt/endpoints'
import { makeTick } from '../src/main/ptt/cue'
import { FakePadSource, idlePad } from '../src/main/quickpanel/pad-service'
import { cableCaptureFor, engineOutputOf, MOUSE_VK, PTT_KEYS, pttFileSchema, resolveTarget, type CaptureDevice, type PttSnapshot } from '../src/shared/ptt'
import { PAD_BUTTONS } from '../src/shared/qp-pad'
import { FILE_RULES } from '../src/main/settings-backup/plan'
import { DATA_FILES } from '../src/main/doctor/data-files'

const HEADSET: CaptureDevice = { id: 'id-headset', name: 'Microphone (HyperX Cloud II)', muted: false }
const WEBCAM: CaptureDevice = { id: 'id-webcam', name: 'Microphone (C920 HD Pro Webcam)', muted: false }
const CABLE: CaptureDevice = { id: 'id-cable', name: 'CABLE Output (VB-Audio Virtual Cable)', muted: false }
const CABLE_IN = 'CABLE Input (VB-Audio Virtual Cable)'

let dir: string
let file: string

interface Harness {
  svc: PttService
  backend: MemoryCaptureBackend
  down: Set<number>
  pads: FakePadSource
  engine: { output: string | null }
  cues: string[]
  errors: string[]
  pushes: PttSnapshot[]
}

function harness(backend = new MemoryCaptureBackend([HEADSET, WEBCAM, CABLE], HEADSET.id)): Harness {
  const down = new Set<number>()
  const pads = new FakePadSource()
  const engine = { output: null as string | null }
  const cues: string[] = []
  const errors: string[] = []
  const pushes: PttSnapshot[] = []
  const svc = new PttService({
    filePath: file,
    safeMode: false,
    backend,
    keyDown: (vk) => down.has(vk),
    pads,
    engineOutput: () => engine.output,
    cue: (k) => cues.push(k),
    push: (s) => pushes.push(s),
    reportError: (m) => errors.push(m),
    log: () => undefined
  })
  return { svc, backend, down, pads, engine, cues, errors, pushes }
}

const X1 = MOUSE_VK.x1

/** Let the 15 ms poll and the queued Windows calls run. */
async function advance(ms: number, h?: Harness): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
  if (h) await h.svc.idle()
}

function onDisk(): ReturnType<typeof pttFileSchema.parse> {
  return pttFileSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
}

beforeEach(() => {
  vi.useFakeTimers()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-ptt-'))
  file = path.join(dir, 'ptt.json')
})

afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('pure helpers', () => {
  it('finds the recording side of the cable an engine sends to', () => {
    expect(cableCaptureFor(CABLE_IN, [HEADSET, CABLE])?.id).toBe('id-cable')
    // PortAudio may cut the name at 31 characters
    expect(cableCaptureFor('CABLE Input (VB-Audio Virtual C', [HEADSET, CABLE])?.id).toBe('id-cable')
    const a: CaptureDevice = { id: 'id-a', name: 'CABLE-A Output (VB-Audio Cable A)', muted: false }
    expect(cableCaptureFor('CABLE-A Input (VB-Audio Cable A)', [CABLE, a])?.id).toBe('id-a')
    expect(cableCaptureFor('Speakers (Realtek(R) Audio)', [CABLE])).toBeNull()
    expect(cableCaptureFor(CABLE_IN, [HEADSET])).toBeNull()
  })

  it('Automatic: the default and the communications device (both when they differ), the cable while an engine runs, a chosen one wins', () => {
    const list = { devices: [HEADSET, WEBCAM, CABLE], defaultId: HEADSET.id, commsId: WEBCAM.id }
    const auto = resolveTarget(null, null, list)
    expect(auto.ok && auto.target.devices.map((d) => d.id)).toEqual(['id-headset', 'id-webcam'])
    expect(auto.ok && auto.target.reason).toBe('default')
    const same = resolveTarget(null, null, { ...list, commsId: HEADSET.id })
    expect(same.ok && same.target.devices.map((d) => d.id)).toEqual(['id-headset'])
    const cable = resolveTarget(null, CABLE_IN, list)
    expect(cable.ok && cable.target).toMatchObject({ reason: 'cable', devices: [{ id: 'id-cable' }], engineOutput: CABLE_IN })
    const chosen = resolveTarget({ id: WEBCAM.id, name: WEBCAM.name }, CABLE_IN, list)
    expect(chosen.ok && chosen.target).toMatchObject({ reason: 'chosen', devices: [{ id: 'id-webcam' }] })
    expect(resolveTarget({ id: 'gone', name: 'Old mic' }, null, list)).toEqual({ ok: false, problem: 'chosenMissing', name: 'Old mic' })
    expect(resolveTarget(null, CABLE_IN, { ...list, devices: [HEADSET] })).toEqual({ ok: false, problem: 'cableMissing', name: CABLE_IN })
    expect(resolveTarget(null, null, { devices: [HEADSET], defaultId: null, commsId: null })).toEqual({ ok: false, problem: 'noDefault', name: '' })
  })

  it("names the engine's output: the microphone engine first, then the voice changer, null when neither runs", () => {
    const none = { micRunning: false, micOutput: null, micOutputs: null, fxRunning: false, fxOutput: null }
    expect(engineOutputOf(none)).toBeNull()
    expect(engineOutputOf({ ...none, micRunning: true, micOutput: CABLE_IN })).toBe(CABLE_IN)
    expect(engineOutputOf({ ...none, micRunning: true, micOutputs: ['Speakers', CABLE_IN] })).toBe(CABLE_IN)
    expect(engineOutputOf({ ...none, fxRunning: true, fxOutput: CABLE_IN })).toBe(CABLE_IN)
  })

  it('maps keys to Windows virtual-key codes and never offers the Windows keys', () => {
    expect(PTT_KEYS['KeyV']?.vk).toBe(0x56)
    expect(PTT_KEYS['F13']?.vk).toBe(0x7c)
    expect(PTT_KEYS['AltLeft']?.vk).toBe(0xa4)
    expect(PTT_KEYS['MetaLeft']).toBeUndefined()
    expect(pttFileSchema.shape.binding.safeParse({ kind: 'key', vk: 0x5b }).success).toBe(false)
  })

  it('makes a valid little WAV for the sound cue', () => {
    const w = makeTick(880)
    expect(w.toString('ascii', 0, 4)).toBe('RIFF')
    expect(w.toString('ascii', 8, 12)).toBe('WAVE')
    expect(w.readUInt32LE(40)).toBe(w.length - 44)
  })

  it('is registered with the Doctor and keeps the PC-only parts out of a backup', () => {
    expect(DATA_FILES.some((f) => f.name === 'ptt.json')).toBe(true)
    expect(FILE_RULES['ptt.json']).toMatchObject({ kind: 'area', areas: ['audio'] })
  })
})

describe('off (the default)', () => {
  it('reads nothing, touches no device and writes no file', async () => {
    const h = harness()
    expect(await h.svc.recoverOnStartup()).toEqual([])
    h.down.add(X1)
    await advance(1000, h)
    expect(h.svc.snapshot()).toMatchObject({ active: false, talking: false, target: null })
    expect(h.backend.calls).toEqual([])
    expect(fs.existsSync(file)).toBe(false)
  })
})

describe('hold to talk', () => {
  it('writes the mute each device had before muting it, and mutes the default and communications devices', async () => {
    const h = harness(new MemoryCaptureBackend([HEADSET, { ...WEBCAM, muted: true }, CABLE], HEADSET.id, WEBCAM.id))
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    expect(onDisk().held).toEqual([
      { id: 'id-headset', name: HEADSET.name, muted: false },
      { id: 'id-webcam', name: WEBCAM.name, muted: true }
    ])
    expect(h.backend.mutedOf('id-headset')).toBe(true)
    expect(h.backend.mutedOf('id-webcam')).toBe(true)
    expect(h.backend.mutedOf('id-cable')).toBe(false)
    expect(h.svc.snapshot()).toMatchObject({ active: true, talking: false, target: { reason: 'default' } })
  })

  it('on while held, muted again only after the release delay (200 ms by default)', async () => {
    const h = harness()
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    h.down.add(X1)
    await advance(20, h)
    expect(h.svc.snapshot().talking).toBe(true)
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    await advance(2000, h) // held for two seconds: stays on
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    h.down.delete(X1)
    await advance(150, h)
    expect(h.backend.mutedOf('id-headset')).toBe(false) // still inside the delay
    await advance(100, h)
    expect(h.svc.snapshot().talking).toBe(false)
    expect(h.backend.mutedOf('id-headset')).toBe(true)
    expect(h.backend.calls).toEqual([`${HEADSET.name} muted`, `${HEADSET.name} on`, `${HEADSET.name} muted`])
  })

  it('a new press inside the delay keeps the microphone on (no off-and-on again)', async () => {
    const h = harness()
    await h.svc.set({ enabled: true, releaseDelayMs: 300 })
    await h.svc.idle()
    h.down.add(X1)
    await advance(20, h)
    h.down.delete(X1)
    await advance(100, h)
    h.down.add(X1)
    await advance(400, h)
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    h.down.delete(X1)
    await advance(400, h)
    expect(h.backend.mutedOf('id-headset')).toBe(true)
    expect(h.backend.calls).toEqual([`${HEADSET.name} muted`, `${HEADSET.name} on`, `${HEADSET.name} muted`])
    expect(h.svc.snapshot().presses).toBe(1)
  })

  it('a delay of 0 mutes at the next read', async () => {
    const h = harness()
    await h.svc.set({ enabled: true, releaseDelayMs: 0 })
    await h.svc.idle()
    h.down.add(X1)
    await advance(20, h)
    h.down.delete(X1)
    await advance(20, h)
    expect(h.backend.mutedOf('id-headset')).toBe(true)
  })

  it('works with a keyboard key and a controller trigger, and plays the cue when it is on', async () => {
    const h = harness()
    await h.svc.set({ enabled: true, binding: { kind: 'key', vk: 0x56 }, cue: true, releaseDelayMs: 0 })
    await h.svc.idle()
    h.down.add(0x56)
    await advance(20, h)
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    h.down.delete(0x56)
    await advance(20, h)
    expect(h.cues).toEqual(['talk', 'mute'])

    await h.svc.set({ binding: { kind: 'pad', button: 'rt' } })
    h.pads.slots[1] = idlePad()
    await advance(1100, h) // the empty slots are looked at once a second
    expect(h.svc.snapshot().padsConnected).toEqual([1])
    h.pads.slots[1] = { ...idlePad(), rt: 200 }
    await advance(20, h)
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    h.pads.slots[1] = { ...idlePad(PAD_BUTTONS.a), rt: 0 }
    await advance(20, h)
    expect(h.backend.mutedOf('id-headset')).toBe(true)
  })
})

describe('toggle', () => {
  it('each press switches; holding the key does not switch again', async () => {
    const h = harness()
    await h.svc.set({ enabled: true, mode: 'toggle' })
    await h.svc.idle()
    h.down.add(X1)
    await advance(500, h)
    expect(h.svc.snapshot().talking).toBe(true)
    h.down.delete(X1)
    await advance(500, h)
    expect(h.svc.snapshot().talking).toBe(true) // let go: stays on (no release delay in toggle)
    h.down.add(X1)
    await advance(20, h)
    h.down.delete(X1)
    await advance(20, h)
    expect(h.svc.snapshot().talking).toBe(false)
    expect(h.backend.mutedOf('id-headset')).toBe(true)
    expect(h.backend.calls).toEqual([`${HEADSET.name} muted`, `${HEADSET.name} on`, `${HEADSET.name} muted`])
  })
})

describe('putting the mute back', () => {
  it('turning it off gives every device exactly the mute it had, and ptt.json forgets them', async () => {
    const h = harness(new MemoryCaptureBackend([HEADSET, { ...WEBCAM, muted: true }], HEADSET.id, WEBCAM.id))
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    h.down.add(X1)
    await advance(20, h) // talking while it is turned off
    await h.svc.set({ enabled: false })
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    expect(h.backend.mutedOf('id-webcam')).toBe(true)
    expect(onDisk().held).toEqual([])
    expect(h.backend.closed).toBe(1)
    const calls = h.backend.calls.length
    await advance(1000, h)
    expect(h.backend.calls.length).toBe(calls) // nothing is read or switched any more
  })

  it('on quit: puts back and says what could not be put back (kept for the next start)', async () => {
    const h = harness()
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    expect(await h.svc.shutdown()).toEqual([])
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    expect(onDisk().enabled).toBe(true) // quitting does not change the setting

    const h2 = harness()
    await h2.svc.recoverOnStartup()
    await h2.svc.idle()
    h2.backend.failWith = 'the device is not connected'
    const problems = await h2.svc.shutdown()
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('the device is not connected')
    expect(onDisk().held.map((x) => x.id)).toEqual(['id-headset'])
  })

  it('after a crash: the next start puts back the mute the file still lists, then mutes again when it is on', async () => {
    const backend = new MemoryCaptureBackend([HEADSET, WEBCAM], HEADSET.id)
    const h = harness(backend)
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    expect(backend.mutedOf('id-headset')).toBe(true)
    // crash: no shutdown. The device stays muted by Windows; the file still lists it.
    vi.clearAllTimers()
    expect(onDisk().held).toEqual([{ id: 'id-headset', name: HEADSET.name, muted: false }])

    const h2 = harness(backend)
    backend.calls.length = 0
    expect(await h2.svc.recoverOnStartup()).toEqual([])
    await h2.svc.idle()
    // first put back (not muted), then the original read again as "not muted" and muted for push to talk
    expect(backend.calls).toEqual([`${HEADSET.name} on`, `${HEADSET.name} muted`])
    expect(onDisk().held).toEqual([{ id: 'id-headset', name: HEADSET.name, muted: false }])
    await h2.svc.shutdown()
    expect(backend.mutedOf('id-headset')).toBe(false)
  })

  it('after a crash with push to talk off: puts back and starts nothing', async () => {
    fs.writeFileSync(file, JSON.stringify({ ...pttFileSchema.parse({ version: 1, enabled: false, mode: 'hold', binding: { kind: 'mouse', button: 'x1' }, releaseDelayMs: 200, device: null, cue: false, held: [{ id: 'id-webcam', name: WEBCAM.name, muted: true }] }) }))
    const backend = new MemoryCaptureBackend([HEADSET, WEBCAM], HEADSET.id)
    const h = harness(backend)
    expect(await h.svc.recoverOnStartup()).toEqual([])
    expect(backend.calls).toEqual([`${WEBCAM.name} muted`])
    expect(onDisk().held).toEqual([])
    expect(h.svc.snapshot().active).toBe(false)
  })
})

describe('the devices change', () => {
  it("when Vizor's engine starts, the cable is muted instead and the microphone gets its own mute back; and back again when it stops", async () => {
    const h = harness()
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    expect(h.backend.mutedOf('id-headset')).toBe(true)
    h.engine.output = CABLE_IN
    await advance(2100, h)
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    expect(h.backend.mutedOf('id-cable')).toBe(true)
    expect(h.svc.snapshot().target).toMatchObject({ reason: 'cable', devices: [{ id: 'id-cable' }] })
    expect(onDisk().held.map((x) => x.id)).toEqual(['id-cable'])
    h.down.add(X1)
    await advance(20, h)
    expect(h.backend.mutedOf('id-cable')).toBe(false)
    h.down.delete(X1)
    h.engine.output = null
    await advance(2100, h)
    expect(h.backend.mutedOf('id-cable')).toBe(false)
    expect(h.backend.mutedOf('id-headset')).toBe(true)
  })

  it('a chosen microphone that is not connected: says so, mutes nothing', async () => {
    const h = harness()
    await h.svc.set({ enabled: true, device: { id: 'gone', name: 'Old USB mic' } })
    await h.svc.idle()
    const s = h.svc.snapshot()
    expect(s.active).toBe(false)
    expect(s.problem).toContain('Old USB mic')
    expect(h.errors).toHaveLength(1)
    expect(h.backend.calls).toEqual([])
    await advance(5000, h) // checked again every 2 s, reported once
    expect(h.errors).toHaveLength(1)
  })

  it('choosing a device gives the earlier ones back', async () => {
    const h = harness()
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    await h.svc.set({ device: { id: WEBCAM.id, name: WEBCAM.name } })
    expect(h.backend.mutedOf('id-headset')).toBe(false)
    expect(h.backend.mutedOf('id-webcam')).toBe(true)
    expect(onDisk().held.map((x) => x.id)).toEqual(['id-webcam'])
  })

  it('a failed switch is reported once and shown', async () => {
    const h = harness()
    await h.svc.set({ enabled: true })
    await h.svc.idle()
    h.backend.failWith = 'Setting the mute failed (0x88890004)'
    h.down.add(X1)
    await advance(20, h)
    h.down.delete(X1)
    await advance(300, h)
    expect(h.errors.filter((e) => e.includes('0x88890004'))).toHaveLength(1)
    expect(h.svc.snapshot().lastError).toContain('0x88890004')
  })
})
