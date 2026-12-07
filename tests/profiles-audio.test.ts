/**
 * profaudio: the sound steps of game profiles (output device, voice changer, app volumes) through the
 * real services with their memory backends: the output device in memory, the voice changer's stand-in
 * engine (safe mode) and the mixer with a fake Windows. Nothing here touches the PC.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryOutputDeviceBackend, outputDevicesState, parseOutputList } from '../src/main/audio/output-device'
import type { MixerBackend, MixerSetRequest } from '../src/main/mixer/backend'
import { MixerService } from '../src/main/mixer/service'
import { MixerStore } from '../src/main/mixer/store'
import { createProfileBackend, voiceLikeOf, type BoostLike, type ColorLike, type MicLike } from '../src/main/profiles/backend'
import { PROCESS_BOUND_KINDS, ProfileEngine } from '../src/main/profiles/engine'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'
import { MemoryResolutionBackend, ResolutionService } from '../src/main/screen/resolution'
import { VoiceFxService } from '../src/main/voicefx/service'
import { MIXER_FILE, type MixerSession } from '../src/shared/mixer'
import { emptyProfile, PROFILES_FILE, profileSettingsSchema, profilesFileSchema, type ProfileSettings } from '../src/shared/profiles'
import { VOICEFX_FILE } from '../src/shared/voicefx'
import { VOICEFX_PRESETS } from '../src/shared/voicefx-effects'

let dir: string
const services: VoiceFxService[] = []
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-profaudio-'))
})
afterEach(async () => {
  for (const s of services.splice(0)) await s.shutdown()
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---- fakes for what the sound steps do not use ----------------------------------------------------------

const unused = (): never => {
  throw new Error('not used in this test')
}
const color = { state: unused, applyLook: unused, setFilterOn: unused, loadProfile: unused, setMode: unused, setParams: unused, setEye: unused } as unknown as ColorLike
const mic: MicLike = { settings: unused, setPreset: unused, restoreSettings: unused }
const boost: BoostLike = { boostOn: unused, config: unused, apply: unused, restoreRunning: unused }

/** Windows' audio sessions in memory (the same shape the mixer tests use). */
class FakeSessions implements MixerBackend {
  sessions: MixerSession[] = []
  async check(): Promise<void> {}
  async list(): Promise<MixerSession[]> {
    return this.sessions.map((s) => ({ ...s }))
  }
  async set(id: string, req: MixerSetRequest): Promise<boolean> {
    const s = this.sessions.find((x) => x.id === id)
    if (!s) return false
    if (req.volume !== undefined) s.volume = req.volume
    if (req.muted !== undefined) s.muted = req.muted
    return true
  }
  add(exe: string, volume: number, muted = false): void {
    this.sessions.push({ id: `{x}|${exe}`, pid: 100 + this.sessions.length, exe, name: exe.replace('.exe', ''), volume, muted, state: 1, system: false })
  }
  get(exe: string): MixerSession {
    return this.sessions.find((s) => s.exe === exe) as MixerSession
  }
}

class Journal implements ChangeRecorder {
  entries: (ChangeInput & { id: string; status: string })[] = []
  reverts: { target: string; ok: boolean }[] = []
  begin(c: ChangeInput): string {
    const id = `j${this.entries.length}`
    this.entries.push({ ...c, id, status: 'pending' })
    return id
  }
  applied(id: string): void {
    const e = this.entries.find((x) => x.id === id)
    if (e) e.status = 'applied'
  }
  failed(id: string): void {
    const e = this.entries.find((x) => x.id === id)
    if (e) e.status = 'failed'
  }
  discard(): void {}
  reverted(_s: string, target: string, o: { ok: boolean }): void {
    this.reverts.push({ target, ok: o.ok })
  }
  amended(): void {}
}

const SPEAKERS = { id: '{0.0.0.00000000}.{speakers}', name: 'Speakers (Realtek)' }
const HEADSET = { id: '{0.0.0.00000000}.{headset}', name: 'Headset (HyperX)' }
const TV = { id: '{0.0.0.00000000}.{tv}', name: 'TV (NVIDIA)' }

const ARC = { id: 'arc', name: 'Arc Raiders' }
const VAL = { id: 'val', name: 'Valorant' }

/** One "run" of the app: the services and the engine over the same data folder. A second call is the next start after a crash. */
function boot(pc: { output: MemoryOutputDeviceBackend; sessions: FakeSessions }, journal = new Journal()) {
  const voiceSvc = new VoiceFxService({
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
    engine: { backoffMs: [10, 10, 10], requestTimeoutMs: 2000, startupTimeoutMs: 2000, quitGraceMs: 500, killTree: null }
  })
  services.push(voiceSvc)
  const mixer = new MixerService({ backend: pc.sessions, store: MixerStore.open(path.join(dir, MIXER_FILE)), ownExe: 'vizor.exe', safeMode: true, timers: { setInterval: () => 1, clearInterval: () => undefined } })
  const resolution = new ResolutionService({ filePath: path.join(dir, 'screen.json'), safeMode: true, backend: new MemoryResolutionBackend(), log: () => undefined })
  const backend = createProfileBackend({ resolution, color, mic, boost, output: pc.output, voice: voiceLikeOf(voiceSvc), mixer })
  const engine = new ProfileEngine({ filePath: path.join(dir, PROFILES_FILE), backend, recorder: journal, now: () => new Date('2026-12-07T12:00:00Z'), safeMode: true, log: () => undefined, gateSkipped: () => new Set() })
  return { engine, voice: voiceSvc, mixer, journal }
}

function pcWith(): { output: MemoryOutputDeviceBackend; sessions: FakeSessions } {
  return { output: new MemoryOutputDeviceBackend([SPEAKERS, HEADSET, TV], SPEAKERS.id), sessions: new FakeSessions() }
}

const with_ = (p: Partial<ProfileSettings>): ProfileSettings => ({ ...emptyProfile(), ...p })

describe('game profiles: the sound steps in the file', () => {
  it('a file written before the sound steps existed still loads: they are "Don\'t change"', () => {
    const old = { resolution: null, filter: null, eye: null, mic: 'Loud', boost: null }
    expect(profileSettingsSchema.parse(old)).toEqual({ ...emptyProfile(), mic: 'Loud' })
    const file = { version: 1, profiles: { arc: old }, active: null, log: [] }
    expect(profilesFileSchema.parse(file).profiles['arc']?.output).toBeNull()
  })

  it('rejects an empty app volume list, a protected-looking path, and an unknown voice preset', () => {
    expect(profileSettingsSchema.safeParse(with_({ volumes: [] })).success).toBe(false)
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), volumes: [{ app: 'C:\\x\\discord.exe', volume: 50 }] }).success).toBe(false)
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), voice: { on: true, preset: 'alien' } }).success).toBe(false)
    expect(profileSettingsSchema.parse({ ...emptyProfile(), volumes: [{ app: 'Discord.EXE', volume: 60 }] }).volumes).toEqual([{ app: 'discord.exe', volume: 60 }])
  })
})

describe('game profiles: output device', () => {
  it('makes the device the default (console and multimedia), journals it, and puts each role back exactly', async () => {
    const pc = pcWith()
    pc.output.defaults.multimedia = TV.id // the two roles can differ: each comes back to its own device
    const { engine, journal } = boot(pc)
    engine.set(ARC.id, with_({ output: HEADSET }))
    const r = await engine.gameStarted(ARC)
    expect(r).toEqual({ applied: 1, failed: [], busyWith: null })
    expect(pc.output.defaults).toEqual({ console: HEADSET.id, multimedia: HEADSET.id, communications: SPEAKERS.id })
    expect(journal.entries[0]).toMatchObject({ source: 'profile', target: 'game profile output', before: `output ${SPEAKERS.name}`, after: `output ${HEADSET.name}`, status: 'applied' })
    expect(await engine.currentFor({ id: 'j0' } as never)).toBe(`output ${HEADSET.name}`)
    expect(await engine.gameExited(ARC)).toEqual([])
    expect(pc.output.defaults).toEqual({ console: SPEAKERS.id, multimedia: TV.id, communications: SPEAKERS.id })
    expect(journal.reverts).toEqual([{ target: 'game profile output', ok: true }])
  })

  it('is left alone when the device already is the default', async () => {
    const pc = pcWith()
    const { engine } = boot(pc)
    engine.set(ARC.id, with_({ output: SPEAKERS }))
    expect((await engine.gameStarted(ARC))?.applied).toBe(0)
    expect(pc.output.calls).toEqual([])
    expect(engine.state().log.some((l) => l.event === 'already' && l.kind === 'output')).toBe(true)
  })

  it('a device that is not connected fails that step visibly; the other steps still run', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.8)
    const { engine } = boot(pc)
    engine.set(ARC.id, with_({ output: { id: '{0.0.0.00000000}.{gone}', name: 'USB Headset' }, volumes: [{ app: 'discord.exe', volume: 60 }] }))
    const r = await engine.gameStarted(ARC)
    expect(r?.failed).toEqual([{ kind: 'output', error: 'USB Headset is not connected, so the output device was left as it is.' }])
    expect(r?.applied).toBe(1)
    expect(pc.output.calls).toEqual([])
    expect(pc.sessions.get('discord.exe').volume).toBe(0.6)
    expect(engine.state().log.find((l) => l.event === 'apply-failed')).toMatchObject({ kind: 'output', detail: expect.stringContaining('USB Headset') })
  })

  it('the earlier device unplugged during the game: not put back, stays listed, and Try again works once it is back', async () => {
    const pc = pcWith()
    const { engine } = boot(pc)
    engine.set(ARC.id, with_({ output: HEADSET }))
    await engine.gameStarted(ARC)
    const speakers = pc.output.devices.splice(0, 1)
    const problems = await engine.gameExited(ARC)
    expect(problems[0]).toMatch(/Speakers \(Realtek\) is not connected now/)
    expect(pc.output.defaults.console).toBe(HEADSET.id) // nothing half done
    expect(engine.state().active?.steps.map((s) => s.kind)).toEqual(['output'])
    pc.output.devices.unshift(...speakers)
    await engine.retry()
    expect(pc.output.defaults.console).toBe(SPEAKERS.id)
    expect(engine.state().active).toBeNull()
  })

  it('after a crash the next start puts the earlier default back', async () => {
    const pc = pcWith()
    boot(pc).engine.set(ARC.id, with_({ output: HEADSET }))
    await boot(pc).engine.gameStarted(ARC)
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    const next = boot(pc) // the app stopped while the profile was on
    const r = await next.engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(pc.output.defaults).toMatchObject({ console: SPEAKERS.id, multimedia: SPEAKERS.id })
    expect(next.engine.state().log[1]).toMatchObject({ event: 'recovered', kind: 'output' })
  })

  it('the page list: devices, the default now, and a list that cannot be read said in words', async () => {
    const out = new MemoryOutputDeviceBackend([SPEAKERS, HEADSET], HEADSET.id)
    expect(await outputDevicesState(out, true)).toEqual({ devices: [SPEAKERS, HEADSET], defaultId: HEADSET.id, problem: null, safeMode: true })
    out.failWith = 'Audio service stopped'
    expect(await outputDevicesState(out, false)).toMatchObject({ devices: [], problem: 'Audio service stopped' })
  })

  it("reads the PowerShell answer, one device or several, and refuses one it cannot read", () => {
    expect(parseOutputList('{"devices":{"id":"a","name":"A"},"console":"a","multimedia":"a","communications":""}')).toEqual({ devices: [{ id: 'a', name: 'A' }], console: 'a', multimedia: 'a', communications: null })
    expect(parseOutputList('{"devices":[{"id":"a","name":""},{"id":"b","name":"B"}],"console":"b","multimedia":"b","communications":"a"}').devices).toEqual([{ id: 'a', name: 'a' }, { id: 'b', name: 'B' }])
    expect(() => parseOutputList('Add-Type : error')).toThrow(/could not be read/)
  })
})

describe('game profiles: voice changer', () => {
  it('turns it on with a preset and puts the earlier voice back and stops it when the game closes', async () => {
    const pc = pcWith()
    const { engine, voice } = boot(pc)
    await voice.set({ inputName: 'Microphone (Fake USB Mic)' })
    const earlier = { ...voice.snapshot().file }
    engine.set(ARC.id, with_({ voice: { on: true, preset: 'robot' } }))
    const r = await engine.gameStarted(ARC)
    expect(r?.failed).toEqual([])
    expect(voice.isRunning()).toBe(true)
    expect(voice.snapshot().file.robot).toBe(VOICEFX_PRESETS.robot.robot)
    expect(engine.state().active?.steps[0]).toMatchObject({ kind: 'voice', before: 'voice off', after: 'voice on robot' })
    await engine.gameExited(ARC)
    expect(voice.isRunning()).toBe(false)
    expect(voice.snapshot().file).toEqual(earlier)
  })

  it('turns a running voice changer off for the game and starts it again after', async () => {
    const pc = pcWith()
    const { engine, voice } = boot(pc)
    await voice.set({ inputName: 'Microphone (Fake USB Mic)' })
    await voice.start()
    engine.set(ARC.id, with_({ voice: { on: false } }))
    await engine.gameStarted(ARC)
    expect(voice.isRunning()).toBe(false)
    await engine.gameExited(ARC)
    expect(voice.isRunning()).toBe(true)
  })

  it('a voice changer that cannot start fails visibly and leaves the earlier voice values', async () => {
    const pc = pcWith()
    const { engine, voice } = boot(pc) // no microphone chosen
    const earlier = { ...voice.snapshot().file }
    engine.set(ARC.id, with_({ voice: { on: true, preset: 'chipmunk' } }))
    const r = await engine.gameStarted(ARC)
    expect(r?.failed[0]).toEqual({ kind: 'voice', error: 'Choose the microphone and the output first.' })
    expect(voice.snapshot().file).toEqual(earlier)
    expect(engine.state().active).toBeNull()
  })

  it('after a crash the voice values go back; the voice changer is not started by itself (with a note)', async () => {
    const pc = pcWith()
    const first = boot(pc)
    await first.voice.set({ inputName: 'Microphone (Fake USB Mic)' })
    await first.voice.start()
    const earlier = { ...first.voice.snapshot().file }
    first.engine.set(ARC.id, with_({ voice: { on: true, preset: 'deep' } }))
    await first.engine.gameStarted(ARC)
    expect(first.voice.snapshot().file.pitch).toBe(VOICEFX_PRESETS.deep.pitch)
    const next = boot(pc)
    const r = await next.engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(next.voice.snapshot().file).toEqual(earlier)
    expect(next.voice.isRunning()).toBe(false)
    expect(next.engine.state().log[1]?.detail).toMatch(/stays off after a restart/)
  })
})

describe('game profiles: app volumes', () => {
  it('sets the listed apps, picks up one that starts later, and puts each exact earlier volume back', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.83, false)
    pc.sessions.add('chrome.exe', 0.5)
    const { engine, mixer } = boot(pc)
    engine.set(ARC.id, with_({ volumes: [{ app: 'discord.exe', volume: 60 }, { app: 'spotify.exe', volume: 20 }] }))
    const r = await engine.gameStarted(ARC)
    expect(r?.applied).toBe(1)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.6)
    expect(pc.sessions.get('chrome.exe').volume).toBe(0.5) // not in the list
    expect(engine.state().active?.steps[0]).toMatchObject({ kind: 'volumes', before: 'discord.exe 83%; spotify.exe not running', after: 'discord.exe 60%; spotify.exe 20%' })
    pc.sessions.add('spotify.exe', 0.9, true)
    await mixer.pollOnce()
    expect(pc.sessions.get('spotify.exe').volume).toBe(0.2)
    expect(await engine.gameExited(ARC)).toEqual([])
    expect(pc.sessions.get('discord.exe')).toMatchObject({ volume: 0.83, muted: false })
    expect(pc.sessions.get('spotify.exe')).toMatchObject({ volume: 0.9, muted: true })
    expect((await mixer.snapshot()).changedCount).toBe(0)
  })

  it('keeps the rule for the whole game when the app already had that volume at the start (a restarted app is set again)', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.6)
    const { engine, mixer } = boot(pc)
    engine.set(ARC.id, with_({ volumes: [{ app: 'discord.exe', volume: 60 }] }))
    await engine.gameStarted(ARC)
    expect(engine.state().log.some((l) => l.event === 'already' && l.kind === 'volumes')).toBe(false)
    // Discord is closed and opened again during the game: it comes back at 100%.
    pc.sessions.sessions = []
    await mixer.pollOnce()
    pc.sessions.add('discord.exe', 1)
    pc.sessions.get('discord.exe').id = '{x}|discord.exe|restarted' // a new process is a new Windows audio session
    await mixer.pollOnce()
    expect(pc.sessions.get('discord.exe').volume).toBe(0.6)
    expect(await engine.gameExited(ARC)).toEqual([])
  })

  it('after a crash the next start puts the volumes back (the mixer\'s own repair leaves them to the profile)', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.7)
    const first = boot(pc)
    first.engine.set(ARC.id, with_({ volumes: [{ app: 'discord.exe', mute: true }] }))
    await first.engine.gameStarted(ARC)
    expect(pc.sessions.get('discord.exe').muted).toBe(true)
    const next = boot(pc)
    expect(await next.mixer.recoverOnStartup()).toBeNull()
    expect(pc.sessions.get('discord.exe').muted).toBe(true)
    await next.engine.recoverOnStartup()
    expect(pc.sessions.get('discord.exe')).toMatchObject({ volume: 0.7, muted: false })
    expect((await next.mixer.snapshot()).changedCount).toBe(0)
  })

  it('"Restore my volumes" during the game: the profile is not applied again, and its put-back says so', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.7)
    const { engine, mixer } = boot(pc)
    engine.set(ARC.id, with_({ volumes: [{ app: 'discord.exe', volume: 10 }] }))
    await engine.gameStarted(ARC)
    await mixer.restoreAll()
    await mixer.pollOnce()
    expect(pc.sessions.get('discord.exe').volume).toBe(0.7)
    await engine.gameExited(ARC)
    expect(engine.state().log.find((l) => l.event === 'restored' && l.kind === 'volumes')?.detail).toMatch(/already put back/)
  })

  it("with the mixer's own rule for the same app: the rule's value while the game still runs, the earliest value at the end", async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.9)
    const { engine, mixer } = boot(pc)
    mixer.saveRule(ARC.id, [{ app: 'discord.exe', volume: 40 }])
    await mixer.gameStarted(ARC.id, ARC.name)
    engine.set(ARC.id, with_({ volumes: [{ app: 'discord.exe', volume: 15 }] }))
    await engine.gameStarted(ARC)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.15)
    await engine.gameExited(ARC)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.4)
    await mixer.gameExited(ARC.id)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.9)
  })
})

describe('game profiles: the sound steps with two games and with Play', () => {
  it('first game wins: the second game changes nothing until the first one has closed', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.8)
    const { engine, voice } = boot(pc)
    await voice.set({ inputName: 'Microphone (Fake USB Mic)' })
    engine.set(ARC.id, with_({ output: HEADSET, volumes: [{ app: 'discord.exe', volume: 50 }] }))
    engine.set(VAL.id, with_({ output: TV, voice: { on: true, preset: 'radio' }, volumes: [{ app: 'discord.exe', volume: 10 }] }))
    await engine.gameStarted(ARC)
    expect((await engine.gameStarted(VAL))?.busyWith).toBe(ARC.name)
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.5)
    expect(voice.isRunning()).toBe(false)
    expect(await engine.gameExited(VAL)).toEqual([]) // not its profile: nothing put back
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    await engine.gameExited(ARC)
    expect(pc.output.defaults.console).toBe(SPEAKERS.id)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.8)
    await engine.gameStarted(VAL)
    expect(pc.output.defaults.console).toBe(TV.id)
    expect(voice.isRunning()).toBe(true)
    await engine.gameExited(VAL)
    expect(pc.output.defaults.console).toBe(SPEAKERS.id)
    expect(voice.isRunning()).toBe(false)
  })

  it('Play: the sound steps are applied before the game is launched (only the boost waits for the process)', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.8)
    const { engine } = boot(pc)
    engine.set(ARC.id, with_({ output: HEADSET, volumes: [{ app: 'discord.exe', volume: 30 }] }))
    expect(PROCESS_BOUND_KINDS).not.toContain('output')
    const r = await engine.gameStarted(ARC, PROCESS_BOUND_KINDS)
    expect(r?.applied).toBe(2)
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    expect(await engine.gameAppeared(ARC, PROCESS_BOUND_KINDS)).toBeNull() // nothing was held back
    await engine.gameExited(ARC)
    expect(pc.output.defaults.console).toBe(SPEAKERS.id)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.8)
  })
})
