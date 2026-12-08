/**
 * appout: each app's own output/input device. Everything runs against the in-memory backend: no test
 * ever changes a real device or a real app's choice.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appOutFileSchema, buildOf, buildSupported, choiceOf, packDeviceId, preferredVariant, unpackDeviceId, type AppOutFile, type AppOutReadApp } from '../src/shared/appout'
import { mixerRuleEntrySchema, type MixerSession } from '../src/shared/mixer'
import { combinedCsharp, MemoryAppOutBackend, parseReading, parseSetResults, PowerShellAppOutBackend, SAMPLE_APPOUT_OUTPUTS } from '../src/main/appout/backend'
import { APPOUT_SPEC, AppOutService } from '../src/main/appout/service'
import { appOutOwner, appOutRefOf } from '../src/main/appout/owner'
import { VersionedStore } from '../src/main/versioned-store'
import type { MixerBackend, MixerSetRequest } from '../src/main/mixer/backend'
import { MixerService } from '../src/main/mixer/service'
import { MixerStore } from '../src/main/mixer/store'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'
import type { JournalEntry } from '../src/shared/restore'

const [SPEAKERS, HEADSET, MONITOR] = SAMPLE_APPOUT_OUTPUTS.map((d) => d.id) as [string, string, string]

class Journal implements ChangeRecorder {
  lines: { id: string; c: ChangeInput; status: string; note?: string }[] = []
  begin(c: ChangeInput): string {
    const id = `j${this.lines.length + 1}`
    this.lines.push({ id, c, status: 'pending' })
    return id
  }
  applied(id: string, note?: string): void {
    const l = this.lines.find((x) => x.id === id)
    if (l) Object.assign(l, { status: 'applied', ...(note ? { note } : {}) })
  }
  failed(id: string, error: string): void {
    const l = this.lines.find((x) => x.id === id)
    if (l) Object.assign(l, { status: 'failed', note: error })
  }
  discard(): void {}
  reverted(_source: string, target: string, o: { ok: boolean }): void {
    const l = [...this.lines].reverse().find((x) => x.c.target === target && x.status !== 'restored')
    if (l) l.status = o.ok ? 'restored' : 'restore-failed'
  }
  amended(_s: string, target: string, p: { what: string; after: string }): void {
    const l = [...this.lines].reverse().find((x) => x.c.target === target)
    if (l) Object.assign(l.c, p)
  }
}

let dir: string
let file: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-appout-test-'))
  file = path.join(dir, 'appout.json')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const timers = { setInterval: () => 1, clearInterval: () => undefined }
function make(b: MemoryAppOutBackend, journal?: Journal, errors: string[] = []): AppOutService {
  return new AppOutService({
    backend: b,
    store: VersionedStore.open(file, APPOUT_SPEC),
    ...(journal ? { recorder: journal } : {}),
    ownExe: 'vizor.exe',
    safeMode: false,
    timers,
    reportError: (m) => errors.push(m)
  })
}
const onDisk = (): AppOutFile => appOutFileSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
function app(b: MemoryAppOutBackend, exe: string): AppOutReadApp {
  const a = b.apps.find((x) => x.exe === exe)
  if (!a) throw new Error(`no ${exe}`)
  return a
}

describe('pure helpers', () => {
  it('reads the Windows build and knows which builds are supported', () => {
    expect(buildOf('10.0.26100')).toBe(26100)
    expect(buildOf('10.0.19045.1')).toBe(19045)
    expect(buildOf('nope')).toBe(0)
    expect(buildSupported(16299)).toBe(false)
    expect(buildSupported(17134)).toBe(true)
    expect(preferredVariant(19045)).toBe('downlevel')
    expect(preferredVariant(22000)).toBe('current')
  })

  it('packs and unpacks the long device id Windows keeps per app', () => {
    const id = '{0.0.0.00000000}.{f6fa7eea-5ceb-47af-a696-34f3512b40ec}'
    expect(packDeviceId(id, 'output')).toBe(`\\\\?\\SWD#MMDEVAPI#${id}#{e6327cad-dcec-4949-ae8a-991e976a79d2}`)
    expect(unpackDeviceId(packDeviceId(id, 'output'))).toBe(id)
    expect(unpackDeviceId(packDeviceId('{0.0.1.00000000}.{x}', 'input'))).toBe('{0.0.1.00000000}.{x}')
    expect(unpackDeviceId('')).toBe('')
    expect(choiceOf(null, SAMPLE_APPOUT_OUTPUTS)).toEqual({ id: null, name: 'Default' })
    expect(choiceOf(HEADSET, SAMPLE_APPOUT_OUTPUTS).name).toContain('HyperX')
  })

  it('a mixer rule line may set only an output device, but must set something', () => {
    expect(mixerRuleEntrySchema.safeParse({ app: 'discord.exe', output: { id: HEADSET, name: 'Headset' } }).success).toBe(true)
    expect(mixerRuleEntrySchema.safeParse({ app: 'discord.exe' }).success).toBe(false)
  })

  it('compiles the mixer code and its own into one unit with every using first', () => {
    const cs = combinedCsharp()
    const firstDecl = cs.search(/\n(public|\[)/)
    const lastUsing = cs.lastIndexOf('using System')
    expect(lastUsing).toBeLessThan(firstDecl)
    expect(cs).toContain('ab3d4648-e242-459f-b02f-541c70306324')
    expect(cs).toContain('2a59116d-6c4f-45e0-a74f-707e3fef9258')
    expect(cs).not.toContain('ClearAllPersistedApplicationDefaultEndpoints') // never clears every app's choice
  })
})

describe('reading the PowerShell answers', () => {
  it('reads the devices and each app, and unpacks the long ids', () => {
    const out = JSON.stringify({
      ok: true,
      variant: 'current',
      problem: '',
      outputs: [{ id: HEADSET, name: 'Headset' }],
      inputs: { id: '{0.0.1.00000000}.{m}', name: 'Mic' },
      apps: [
        { pid: 10, exe: 'Discord.exe', name: 'Discord', playing: true, output: packDeviceId(HEADSET, 'output'), input: '', error: '' },
        { pid: 11, exe: 'spotify.exe', name: '', playing: false, output: '', input: '', error: 'E_FAIL' }
      ]
    })
    const r = parseReading(out, 26100)
    expect(r.support).toEqual({ ok: true, variant: 'current' })
    expect(r.inputs).toHaveLength(1)
    expect(r.apps[0]).toMatchObject({ exe: 'discord.exe', output: HEADSET, input: null, error: null })
    expect(r.apps[1]).toMatchObject({ name: 'spotify.exe', error: 'E_FAIL' })
  })

  it('says "not supported on this Windows version" when Windows did not answer on either interface', () => {
    const r = parseReading(JSON.stringify({ ok: false, problem: 'current 0x80004002, downlevel 0x80004002', outputs: [], inputs: [], apps: [] }), 19045)
    expect(r.support.ok).toBe(false)
    expect(r.support.ok === false && r.support.reason).toMatch(/Not supported on this Windows version \(build 19045\)/)
  })

  it('a change Windows did not keep, or a device that is not connected, is a failure for that app only', () => {
    const reqs = [
      { pid: 1, exe: 'a.exe', flow: 'output' as const, id: HEADSET },
      { pid: 2, exe: 'b.exe', flow: 'output' as const, id: HEADSET },
      { pid: 3, exe: 'c.exe', flow: 'input' as const, id: null },
      { pid: 4, exe: 'd.exe', flow: 'output' as const, id: MONITOR }
    ]
    const r = parseSetResults(
      JSON.stringify([
        { ok: true, now: packDeviceId(HEADSET, 'output'), error: '' },
        { ok: true, now: '', error: '' },
        { ok: true, now: '', error: '' },
        { ok: false, now: '', error: 'Exception calling "Put": NOTCONNECTED' }
      ]),
      reqs
    )
    expect(r.map((x) => x.ok)).toEqual([true, false, true, false])
    expect(r[1]?.error).toMatch(/did not keep/)
    expect(r[3]?.error).toMatch(/not connected/)
  })

  it('refuses an old Windows before running anything', async () => {
    if (process.platform !== 'win32') return
    const b = new PowerShellAppOutBackend(1000, '10.0.16299')
    const r = await b.read()
    expect(r.support.ok === false && r.support.reason).toMatch(/Not supported on this Windows version \(build 16299\)/)
    await expect(b.set([{ pid: 1, exe: 'a.exe', flow: 'output', id: null }])).rejects.toThrow(/Not supported/)
  })
})

describe('choosing on the page', () => {
  it('records what the app had before it changes it, and shows the change', async () => {
    const b = new MemoryAppOutBackend()
    const j = new Journal()
    const svc = make(b, j)
    const s = await svc.setApp('spotify.exe', 'output', SPEAKERS)
    expect(app(b, 'spotify.exe').output).toBe(SPEAKERS)
    expect(onDisk().held).toMatchObject([{ exe: 'spotify.exe', flow: 'output', original: { id: null }, owners: ['manual'], manual: { id: SPEAKERS } }])
    const row = s.apps.find((a) => a.exe === 'spotify.exe')
    expect(row).toMatchObject({ changed: true, restartHint: true, error: null })
    expect(j.lines[0]).toMatchObject({ status: 'applied', c: { source: 'appout', before: 'Spotify: Default', persistent: true } })
  })

  it('setting it back to what it had drops the record and settles the history line', async () => {
    const b = new MemoryAppOutBackend()
    const j = new Journal()
    const svc = make(b, j)
    await svc.setApp('discord.exe', 'output', SPEAKERS)
    await svc.setApp('discord.exe', 'output', HEADSET)
    expect(onDisk().held).toEqual([])
    expect(j.lines[0]?.status).toBe('restored')
  })

  it('a failure is said for that app, and nothing is left recorded', async () => {
    const b = new MemoryAppOutBackend()
    b.failFor.set('chrome.exe', 'Windows refused (0x80070005)')
    const j = new Journal()
    const svc = make(b, j)
    await expect(svc.setApp('chrome.exe', 'output', HEADSET)).rejects.toThrow(/Google Chrome: Windows refused/)
    expect(onDisk().held).toEqual([])
    expect(j.lines[0]?.status).toBe('failed')
    expect((await svc.state()).apps.find((a) => a.exe === 'chrome.exe')?.error).toMatch(/Windows refused/)
  })

  it('refuses an app that is not running, a device that is not connected, and protected programs', async () => {
    const svc = make(new MemoryAppOutBackend())
    await expect(svc.setApp('notepad.exe', 'output', HEADSET)).rejects.toThrow(/not running/)
    await expect(svc.setApp('spotify.exe', 'output', '{0.0.0.00000000}.{gone}')).rejects.toThrow(/not connected/)
    await expect(svc.setApp('audiodg.exe', 'output', HEADSET)).rejects.toThrow()
    await expect(svc.setApp('vizor.exe', 'output', HEADSET)).rejects.toThrow()
  })

  it('"Reset all to default" sends every app with its own device back to Default and keeps the originals for History', async () => {
    const b = new MemoryAppOutBackend()
    app(b, 'chrome.exe').input = '{0.0.1.00000000}.{sample-webcam-mic}'
    const j = new Journal()
    const svc = make(b, j)
    const r = await svc.resetAll()
    expect(r.changed).toBe(2)
    expect(r.problems).toEqual([])
    expect(app(b, 'discord.exe').output).toBeNull()
    expect(app(b, 'chrome.exe').input).toBeNull()
    expect(onDisk().held.map((h) => [h.exe, h.flow, h.original.id])).toEqual([
      ['discord.exe', 'output', HEADSET],
      ['chrome.exe', 'input', '{0.0.1.00000000}.{sample-webcam-mic}']
    ])
    // History's Undo puts the exact original back.
    const owner = appOutOwner(svc)
    const entry = { ref: j.lines[0]?.c.ref, before: j.lines[0]?.c.before, after: j.lines[0]?.c.after } as unknown as JournalEntry
    expect(await owner.hasRecord?.(entry)).toBe(true)
    await owner.undo(entry)
    expect(app(b, 'discord.exe').output).toBe(HEADSET)
    expect(await owner.hasRecord?.(entry)).toBe(false)
  })

  it('says plainly when this Windows has no per-app devices, and changes nothing', async () => {
    const b = new MemoryAppOutBackend()
    b.unsupported = 'Not supported on this Windows version (build 16299).'
    const svc = make(b)
    const s = await svc.state()
    expect(s).toMatchObject({ supported: false, problem: 'Not supported on this Windows version (build 16299).', apps: [] })
    await expect(svc.setApp('spotify.exe', 'output', HEADSET)).rejects.toThrow(/Not supported/)
    await expect(svc.resetAll()).rejects.toThrow(/Not supported/)
  })

  it('refuses every change while appout.json cannot be read, and leaves the file alone', async () => {
    fs.writeFileSync(file, '{ broken')
    const svc = make(new MemoryAppOutBackend())
    expect((await svc.state()).problem).toMatch(/not valid JSON/)
    await expect(svc.setApp('spotify.exe', 'output', HEADSET)).rejects.toThrow()
    expect(fs.readFileSync(file, 'utf8')).toBe('{ broken')
    await svc.resetBroken()
    expect((await svc.state()).problem).toBeNull()
  })
})

describe("a game's rule", () => {
  const RULE = [
    { app: 'spotify.exe', output: { id: SPEAKERS, name: 'Speakers' } },
    { app: 'discord.exe', output: { id: MONITOR, name: 'Monitor' } }
  ]

  it('sends the apps when the game starts and puts back exactly what each had when it exits', async () => {
    const b = new MemoryAppOutBackend()
    const j = new Journal()
    const svc = make(b, j)
    await svc.gameStarted('g1', 'Arc Raiders', RULE)
    expect(app(b, 'spotify.exe').output).toBe(SPEAKERS)
    expect(app(b, 'discord.exe').output).toBe(MONITOR)
    expect(onDisk().held.map((h) => [h.exe, h.original.id, h.owners])).toEqual([
      ['spotify.exe', null, ['game:g1']],
      ['discord.exe', HEADSET, ['game:g1']]
    ])
    expect(j.lines[0]).toMatchObject({ status: 'applied', c: { target: 'App devices for Arc Raiders' } })
    expect(await svc.gameExited('g1')).toEqual([])
    expect(app(b, 'spotify.exe').output).toBeNull()
    expect(app(b, 'discord.exe').output).toBe(HEADSET)
    expect(onDisk().held).toEqual([])
    expect(j.lines[0]?.status).toBe('restored')
  })

  it('an app that opens mid-game gets its device; one closed at exit is put back when it opens again', async () => {
    const b = new MemoryAppOutBackend()
    const spotify = app(b, 'spotify.exe')
    b.apps = b.apps.filter((a) => a.exe !== 'spotify.exe')
    const svc = make(b)
    await svc.gameStarted('g1', 'Arc Raiders', RULE)
    expect(b.calls).toEqual(['discord.exe output LG ULTRAGEAR (NVIDIA High Definition Audio)'])
    b.apps.push(spotify)
    await svc.poll()
    expect(spotify.output).toBe(SPEAKERS)
    // Spotify closes before the game does: Windows still keeps its choice.
    b.apps = b.apps.filter((a) => a.exe !== 'spotify.exe')
    expect(await svc.gameExited('g1')).toEqual([])
    expect(app(b, 'discord.exe').output).toBe(HEADSET)
    expect(onDisk().held).toMatchObject([{ exe: 'spotify.exe', pending: true, owners: [] }])
    expect((await svc.state()).pending.map((p) => p.exe)).toEqual(['spotify.exe'])
    // It opens again (with the game's device, as Windows kept it): put back.
    b.apps.push(spotify)
    const s = await svc.state()
    expect(spotify.output).toBeNull()
    expect(s.pending).toEqual([])
    expect(onDisk().held).toEqual([])
  })

  it('a device that is not connected is said, and the other apps still switch', async () => {
    const b = new MemoryAppOutBackend()
    const errors: string[] = []
    const svc = make(b, undefined, errors)
    await svc.gameStarted('g1', 'Arc Raiders', [...RULE, { app: 'chrome.exe', output: { id: '{0.0.0.00000000}.{unplugged}', name: 'USB DAC' } }])
    expect(app(b, 'spotify.exe').output).toBe(SPEAKERS)
    expect(errors.join(' ')).toMatch(/Google Chrome was not sent to USB DAC/)
    expect((await svc.state()).apps.find((a) => a.exe === 'chrome.exe')?.error).toMatch(/USB DAC/)
  })

  it('raises when no app of the rule could be switched', async () => {
    const b = new MemoryAppOutBackend()
    b.failFor.set('spotify.exe', 'E_ACCESSDENIED')
    b.failFor.set('discord.exe', 'E_ACCESSDENIED')
    const svc = make(b)
    await expect(svc.gameStarted('g1', 'Arc Raiders', RULE)).rejects.toThrow(/No app of the game's rule/)
    expect(onDisk().held).toEqual([])
  })

  it("a choice made on the page during the game is kept when the game's rule comes off", async () => {
    const b = new MemoryAppOutBackend()
    const svc = make(b)
    await svc.gameStarted('g1', 'Arc Raiders', RULE)
    await svc.setApp('spotify.exe', 'output', HEADSET)
    await svc.gameExited('g1')
    expect(app(b, 'spotify.exe').output).toBe(HEADSET)
    expect(onDisk().held).toMatchObject([{ exe: 'spotify.exe', owners: ['manual'], original: { id: null } }])
  })

  it('a crash: the next start puts back what the game had changed', async () => {
    const b = new MemoryAppOutBackend()
    await make(b).gameStarted('g1', 'Arc Raiders', RULE)
    // Vizor stopped without the exit; a new run reads the record.
    const j = new Journal()
    const next = make(b, j)
    const note = await next.recoverOnStartup()
    expect(note).toMatch(/put back the devices of 2 apps/)
    expect(app(b, 'spotify.exe').output).toBeNull()
    expect(app(b, 'discord.exe').output).toBe(HEADSET)
    expect(onDisk().held).toEqual([])
    expect(await make(b).recoverOnStartup()).toBeNull()
  })

  it('History can undo a running game\'s change; the rule is not applied again until the game exits', async () => {
    const b = new MemoryAppOutBackend()
    const j = new Journal()
    const svc = make(b, j)
    await svc.gameStarted('g1', 'Arc Raiders', RULE)
    const ref = appOutRefOf({ ref: j.lines[0]?.c.ref } as unknown as JournalEntry)
    expect(ref).toEqual({ kind: 'game', id: 'g1' })
    await svc.undoRef(ref)
    expect(app(b, 'spotify.exe').output).toBeNull()
    await svc.poll()
    expect(app(b, 'spotify.exe').output).toBeNull()
    expect(await svc.gameExited('g1')).toEqual([])
  })
})

// ---- the mixer is the one rule system: a rule line's output goes through the routes -----------------------------

class FakeMixer implements MixerBackend {
  sessions: MixerSession[] = [{ id: 's1', pid: 4200, exe: 'spotify.exe', name: 'Spotify', volume: 0.8, muted: false, state: 1, system: false }]
  sets: { id: string; req: MixerSetRequest }[] = []
  async check(): Promise<void> {}
  async list(): Promise<MixerSession[]> {
    return this.sessions.map((s) => ({ ...s }))
  }
  async set(id: string, req: MixerSetRequest): Promise<boolean> {
    this.sets.push({ id, req })
    return true
  }
}

describe('through the mixer rule', () => {
  it('a line with only an output device switches the app and never touches its volume', async () => {
    const b = new MemoryAppOutBackend()
    const routes = make(b)
    const mb = new FakeMixer()
    const mixer = new MixerService({ backend: mb, routes, store: MixerStore.open(path.join(dir, 'mixer.json')), ownExe: 'vizor.exe', safeMode: false, timers, reportError: () => undefined })
    mixer.saveRule('g1', [{ app: 'spotify.exe', output: { id: SPEAKERS, name: 'Speakers' } }])
    await mixer.gameStarted('g1', 'Arc Raiders')
    expect(app(b, 'spotify.exe').output).toBe(SPEAKERS)
    expect(mb.sets).toEqual([])
    await mixer.pollOnce()
    expect(mb.sets).toEqual([])
    expect(await mixer.gameExited('g1')).toEqual([])
    expect(app(b, 'spotify.exe').output).toBeNull()
  })

  it('volumes and devices both apply, and a device failure is said without losing the volume', async () => {
    const b = new MemoryAppOutBackend()
    b.failFor.set('spotify.exe', 'E_FAIL')
    const mb = new FakeMixer()
    const mixer = new MixerService({ backend: mb, routes: make(b), store: MixerStore.open(path.join(dir, 'mixer.json')), ownExe: 'vizor.exe', safeMode: false, timers, reportError: () => undefined })
    mixer.saveRule('g1', [{ app: 'spotify.exe', volume: 40, output: { id: SPEAKERS, name: 'Speakers' } }])
    await expect(mixer.gameStarted('g1', 'Arc Raiders')).rejects.toThrow(/Spotify: E_FAIL/)
    expect(mb.sets).toEqual([{ id: 's1', req: { volume: 0.4 } }])
    await mixer.shutdown()
  })
})
