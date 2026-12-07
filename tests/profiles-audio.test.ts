/**
 * profaudio: the sound steps of game profiles (output device, voice changer; volmerge: app volumes are the
 * mixer's rule, moved there from v2.4.38 profiles) through the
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
import { PROCESS_BOUND_KINDS, ProfileEngine, type ProfileEngineDeps } from '../src/main/profiles/engine'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'
import { MemoryResolutionBackend, ResolutionService } from '../src/main/screen/resolution'
import { VoiceFxService } from '../src/main/voicefx/service'
import { createDefaultMixerFile, MIXER_FILE, type MixerSession } from '../src/shared/mixer'
import { emptyProfile, PROFILE_STEP_KINDS, PROFILES_FILE, profileSettingsSchema, profilesFileSchema, storedProfileSettingsSchema, type ProfileSettings } from '../src/shared/profiles'
import type { JournalEntry } from '../src/shared/restore'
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
function boot(pc: { output: MemoryOutputDeviceBackend; sessions: FakeSessions }, journal = new Journal(), extra: Pick<ProfileEngineDeps, 'gameName' | 'notice'> = {}) {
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
  const engine = new ProfileEngine({ filePath: path.join(dir, PROFILES_FILE), backend, recorder: journal, now: () => new Date('2026-12-07T12:00:00Z'), safeMode: true, log: () => undefined, gateSkipped: () => new Set(), mixerRules: mixer, ...extra }) // volmerge: mixerRules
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

  it('rejects an unknown voice preset', () => {
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), voice: { on: true, preset: 'alien' } }).success).toBe(false)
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
    engine.set(ARC.id, with_({ output: { id: '{0.0.0.00000000}.{gone}', name: 'USB Headset' }, voice: { on: false } }))
    const r = await engine.gameStarted(ARC)
    expect(r?.failed).toEqual([{ kind: 'output', error: 'USB Headset is not connected, so the output device was left as it is.' }])
    expect(r?.applied).toBe(0) // the voice changer was already off: left alone
    expect(engine.state().log.some((l) => l.event === 'already' && l.kind === 'voice')).toBe(true)
    expect(pc.output.calls).toEqual([])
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

describe('volmerge: app volumes per game are the mixer rule, not a profile step', () => {
  /** game-profiles.json as v2.4.38 wrote it: every profile has `volumes` (null when not chosen). */
  function writeOld(profiles: Record<string, unknown>, extra: Record<string, unknown> = {}): void {
    const base = { resolution: null, filter: null, eye: null, mic: null, output: null, voice: null, volumes: null, boost: null }
    const all = Object.fromEntries(Object.entries(profiles).map(([id, p]) => [id, { ...base, ...(p as object) }]))
    fs.writeFileSync(path.join(dir, PROFILES_FILE), JSON.stringify({ version: 1, profiles: all, active: null, log: [], ...extra }))
  }
  const NAMES: Record<string, string> = { arc: 'Arc Raiders', val: 'Valorant' }

  it('a profile no longer has an app volumes step: the choices refuse it, the stored file still reads it', () => {
    expect(PROFILE_STEP_KINDS).not.toContain('volumes')
    expect(profileSettingsSchema.safeParse({ ...emptyProfile(), volumes: [{ app: 'discord.exe', volume: 60 }] }).success).toBe(false)
    expect(storedProfileSettingsSchema.parse({ ...emptyProfile(), volumes: [{ app: 'Discord.EXE', volume: 60 }] }).volumes).toEqual([{ app: 'discord.exe', volume: 60 }])
    expect(storedProfileSettingsSchema.safeParse({ ...emptyProfile(), volumes: [] }).success).toBe(false)
    expect(storedProfileSettingsSchema.safeParse({ ...emptyProfile(), volumes: [{ app: 'C:\\x\\discord.exe', volume: 50 }] }).success).toBe(false)
  })

  it('migration: a v2.4.38 profile\'s app volumes become the game\'s mixer rule when it has none, and then apply as that rule', async () => {
    writeOld({ arc: { volumes: [{ app: 'discord.exe', volume: 60 }, { app: 'spotify.exe', mute: true }] }, val: { mic: 'Loud' } })
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.9)
    const notices: string[] = []
    const { engine, mixer } = boot(pc, new Journal(), { gameName: (id) => NAMES[id] ?? null, notice: (_t, b) => notices.push(b) })
    expect(engine.state().profiles['arc']).toEqual(emptyProfile()) // the page never sees the left-over
    const r = await engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(r.notes.join('\n')).toMatch(/Arc Raiders.*discord\.exe 60%.*now the rule on Audio › App volumes/)
    expect(mixer.ruleOf('arc')).toEqual([{ app: 'discord.exe', volume: 60 }, { app: 'spotify.exe', mute: true }])
    expect(notices).toEqual([]) // moved, nothing dropped
    // The profile had only app volumes: it is gone; the other one keeps its choices without the key.
    const file = JSON.parse(fs.readFileSync(path.join(dir, PROFILES_FILE), 'utf8')) as { profiles: Record<string, Record<string, unknown>>; log: { event: string; kind: string | null; detail: string }[] }
    expect(file.profiles['arc']).toBeUndefined()
    expect(file.profiles['val']).toEqual({ ...emptyProfile(), mic: 'Loud' })
    expect('volumes' in (file.profiles['val'] as object)).toBe(false)
    expect(file.log.find((l) => l.event === 'note' && l.kind === 'volumes')?.detail).toMatch(/discord\.exe 60%/)
    // The profile does not touch app volumes any more; the mixer's rule does when the game runs.
    expect(await engine.gameStarted(ARC)).toBeNull()
    expect(pc.sessions.get('discord.exe').volume).toBe(0.9)
    await mixer.gameStarted(ARC.id, ARC.name)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.6)
    await mixer.gameExited(ARC.id)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.9)
    // A second start has nothing left to move.
    expect((await boot(pc).engine.recoverOnStartup()).notes).toEqual([])
  })

  it('migration: a game that already has a mixer rule keeps it; the profile\'s copy is dropped with a notice that says which', async () => {
    fs.writeFileSync(path.join(dir, MIXER_FILE), JSON.stringify({ ...createDefaultMixerFile(), rules: { arc: { entries: [{ app: 'discord.exe', volume: 40 }] } } }))
    writeOld({ arc: { output: HEADSET, volumes: [{ app: 'discord.exe', volume: 15 }, { app: 'chrome.exe', mute: true }] } })
    const notices: { title: string; body: string }[] = []
    const { engine, mixer } = boot(pcWith(), new Journal(), { gameName: (id) => NAMES[id] ?? null, notice: (title, body) => notices.push({ title, body }) })
    const r = await engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(mixer.ruleOf('arc')).toEqual([{ app: 'discord.exe', volume: 40 }])
    expect(notices).toHaveLength(1)
    expect(notices[0]?.title).toBe('App volumes of Arc Raiders')
    expect(notices[0]?.body).toContain('discord.exe 15%; chrome.exe muted') // what was dropped
    expect(notices[0]?.body).toContain('discord.exe 40%') // what was kept
    expect(engine.state().log.find((l) => l.event === 'note' && l.kind === 'volumes')?.detail).toBe(notices[0]?.body)
    // The rest of the profile stays.
    expect(engine.state().profiles['arc']).toEqual({ ...emptyProfile(), output: HEADSET })
    const raw = JSON.parse(fs.readFileSync(path.join(dir, PROFILES_FILE), 'utf8')) as { profiles: Record<string, object> }
    expect('volumes' in (raw.profiles['arc'] as object)).toBe(false)
  })

  it('migration: mixer.json that cannot be read keeps the app volumes in the profile file (said), and the next start moves them', async () => {
    fs.writeFileSync(path.join(dir, MIXER_FILE), '{ not json')
    writeOld({ arc: { volumes: [{ app: 'discord.exe', volume: 60 }] } })
    const first = boot(pcWith(), new Journal(), { gameName: (id) => NAMES[id] ?? null })
    const r = await first.engine.recoverOnStartup()
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toMatch(/Arc Raiders.*discord\.exe 60%.*could not be moved.*next start/)
    // Editing the profile meanwhile does not lose them.
    first.engine.set(ARC.id, with_({ mic: 'Loud' }))
    first.engine.set(ARC.id, emptyProfile())
    const kept = JSON.parse(fs.readFileSync(path.join(dir, PROFILES_FILE), 'utf8')) as { profiles: Record<string, { volumes?: unknown }> }
    expect(kept.profiles['arc']?.volumes).toEqual([{ app: 'discord.exe', volume: 60 }])
    fs.rmSync(path.join(dir, MIXER_FILE))
    const next = boot(pcWith(), new Journal(), { gameName: (id) => NAMES[id] ?? null })
    expect((await next.engine.recoverOnStartup()).problems).toEqual([])
    expect(next.mixer.ruleOf('arc')).toEqual([{ app: 'discord.exe', volume: 60 }])
    expect(next.engine.state().profiles['arc']).toBeUndefined()
  })

  it('migration: app volumes the mixer refuses as a rule are dropped with a notice and a problem, never silently', async () => {
    writeOld({ arc: { mic: 'Loud', volumes: [{ app: 'vizor.exe', volume: 10 }] } }) // Vizor itself is never changed
    const notices: string[] = []
    const { engine, mixer } = boot(pcWith(), new Journal(), { gameName: (id) => NAMES[id] ?? null, notice: (_t, b) => notices.push(b) })
    const r = await engine.recoverOnStartup()
    expect(r.problems).toHaveLength(1)
    expect(r.problems[0]).toMatch(/vizor\.exe 10%.*were removed/)
    expect(notices).toEqual(r.problems)
    expect(mixer.ruleOf('arc')).toBeNull()
    expect(engine.state().profiles['arc']).toEqual({ ...emptyProfile(), mic: 'Loud' })
  })

  it('crash restore: a v2.4.38 `volumes` step that was on is put back at the next start, journalled and logged', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.25, true) // what v2.4.38 set: muted at 25%
    const sid = pc.sessions.get('discord.exe').id
    // mixer.json as v2.4.38 left it: Discord held by the profile step, with its earlier value.
    fs.writeFileSync(path.join(dir, MIXER_FILE), JSON.stringify({ ...createDefaultMixerFile(), held: [{ id: sid, exe: 'discord.exe', name: 'discord', volume: 0.7, muted: false, owners: ['profile:arc'], at: '2026-12-01T10:00:00.000Z' }] }))
    const step = { kind: 'volumes', before: 'discord.exe 70%', after: 'discord.exe 25%, muted', token: { gameId: 'arc', apps: ['discord.exe'] }, journalId: 'old1' }
    writeOld({ arc: { volumes: [{ app: 'discord.exe', volume: 25, mute: true }] } }, { active: { gameId: 'arc', gameName: 'Arc Raiders', startedAt: '2026-12-01T10:00:00.000Z', steps: [step] }, log: [{ at: '2026-12-01T10:00:00.000Z', gameId: 'arc', gameName: 'Arc Raiders', event: 'applied', kind: 'volumes', detail: 'discord.exe 25%, muted' }] })
    const journal = new Journal()
    const { engine, mixer } = boot(pc, journal, { gameName: (id) => NAMES[id] ?? null })
    // History shows the value now for that line.
    const entry = { id: 'old1', source: 'profile', target: 'game profile volumes' } as unknown as JournalEntry
    expect(engine.hasRecord(entry)).toBe(true)
    expect(await engine.currentFor(entry)).toBe('discord.exe 25%, muted')
    const r = await engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(pc.sessions.get('discord.exe')).toMatchObject({ volume: 0.7, muted: false })
    expect((await mixer.snapshot()).changedCount).toBe(0)
    expect(engine.state().active).toBeNull()
    expect(journal.reverts).toEqual([{ target: 'game profile volumes', ok: true }])
    expect(engine.state().log.some((l) => l.event === 'recovered' && l.kind === 'volumes')).toBe(true)
    expect(mixer.ruleOf('arc')).toEqual([{ app: 'discord.exe', volume: 25, mute: true }]) // and the choice itself moved
  })

  it("History's Undo of a v2.4.38 `volumes` step still on puts it back; one already put back by Restore my volumes says so", async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.3)
    pc.sessions.add('spotify.exe', 0.1)
    const held = (exe: string, volume: number): object => ({ id: pc.sessions.get(exe).id, exe, name: exe, volume, muted: false, owners: ['profile:arc'], at: '2026-12-01T10:00:00.000Z' })
    fs.writeFileSync(path.join(dir, MIXER_FILE), JSON.stringify({ ...createDefaultMixerFile(), held: [held('discord.exe', 0.8), held('spotify.exe', 0.5)] }))
    const step = { kind: 'volumes', before: 'x', after: 'y', token: { gameId: 'arc', apps: ['discord.exe', 'spotify.exe'] }, journalId: 'old1' }
    writeOld({}, { active: { gameId: 'arc', gameName: 'Arc Raiders', startedAt: '2026-12-01T10:00:00.000Z', steps: [step] } })
    const { engine, mixer } = boot(pc)
    await engine.undoEntry({ id: 'old1' } as unknown as JournalEntry)
    expect(pc.sessions.get('discord.exe').volume).toBe(0.8)
    expect(pc.sessions.get('spotify.exe').volume).toBe(0.5)
    expect(mixer.legacyProfileHolds('arc')).toBe(false)
    expect(engine.state().active).toBeNull()
    // Restore my volumes first: the step's put-back has nothing left and says so.
    fs.writeFileSync(path.join(dir, MIXER_FILE), JSON.stringify({ ...createDefaultMixerFile(), held: [held('discord.exe', 0.6)] }))
    writeOld({}, { active: { gameId: 'arc', gameName: 'Arc Raiders', startedAt: '2026-12-01T10:00:00.000Z', steps: [step] } })
    const again = boot(pc)
    await again.mixer.restoreAll()
    expect((await again.engine.recoverOnStartup()).problems).toEqual([])
    expect(again.engine.state().log.find((l) => l.event === 'recovered' && l.kind === 'volumes')?.detail).toMatch(/already put back/)
  })

  it('the game profile panel edits the mixer rule itself (the same editor and IPC as Audio › App volumes)', async () => {
    const panel = fs.readFileSync(new URL('../src/renderer/src/pages/GameProfileSound.tsx', import.meta.url), 'utf8')
    const tab = fs.readFileSync(new URL('../src/renderer/src/pages/Audio/MixerTab.tsx', import.meta.url), 'utf8')
    for (const src of [panel, tab]) {
      expect(src).toContain("import { RuleEditor } from './")
      expect(src).toContain("invoke('mixer:saveRule', { gameId: id, entries })")
      expect(src).toContain('saved={snap.rules[')
    }
    expect(panel).not.toMatch(/save\(\{ volumes/)
    // What mixer:saveRule does (src/main/app.ts): the rule changes, the profile does not; both pages read it back.
    const { engine, mixer } = boot(pcWith())
    engine.set(ARC.id, with_({ mic: 'Loud' }))
    mixer.saveRule(ARC.id, [{ app: 'discord.exe', volume: 30 }])
    expect((await mixer.snapshot()).rules['arc']?.entries).toEqual([{ app: 'discord.exe', volume: 30 }])
    expect(engine.state().profiles['arc']).toEqual({ ...emptyProfile(), mic: 'Loud' })
    mixer.saveRule(ARC.id, null)
    expect((await mixer.snapshot()).rules['arc']).toBeUndefined()
  })
})

describe('game profiles: the sound steps with two games and with Play', () => {
  it('first game wins: the second game changes nothing until the first one has closed', async () => {
    const pc = pcWith()
    pc.sessions.add('discord.exe', 0.8)
    const { engine, voice } = boot(pc)
    await voice.set({ inputName: 'Microphone (Fake USB Mic)' })
    engine.set(ARC.id, with_({ output: HEADSET }))
    engine.set(VAL.id, with_({ output: TV, voice: { on: true, preset: 'radio' } }))
    await engine.gameStarted(ARC)
    expect((await engine.gameStarted(VAL))?.busyWith).toBe(ARC.name)
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    expect(voice.isRunning()).toBe(false)
    expect(await engine.gameExited(VAL)).toEqual([]) // not its profile: nothing put back
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    await engine.gameExited(ARC)
    expect(pc.output.defaults.console).toBe(SPEAKERS.id)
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
    engine.set(ARC.id, with_({ output: HEADSET }))
    expect(PROCESS_BOUND_KINDS).not.toContain('output')
    const r = await engine.gameStarted(ARC, PROCESS_BOUND_KINDS)
    expect(r?.applied).toBe(1)
    expect(pc.output.defaults.console).toBe(HEADSET.id)
    expect(await engine.gameAppeared(ARC, PROCESS_BOUND_KINDS)).toBeNull() // nothing was held back
    await engine.gameExited(ARC)
    expect(pc.output.defaults.console).toBe(SPEAKERS.id)
  })
})
