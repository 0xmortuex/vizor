/**
 * footeq: Game EQ through Equalizer APO. The config.txt line (added and removed exactly, idempotent), the
 * preset → EAPO text, finding EAPO from reg.exe output, the service over a pretend EAPO folder, and the game
 * profile step (applied at start, put back at exit and after a crash). Nothing here touches the real EAPO.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryOutputDeviceBackend } from '../src/main/audio/output-device'
import { fakeEapoFinder, parseGuidSubkeys, parseRegValue, type EapoFinder } from '../src/main/footeq/eapo'
import { FootEqService } from '../src/main/footeq/service'
import { createProfileBackend, type BoostLike, type ColorLike, type MicLike, type VoiceLike } from '../src/main/profiles/backend'
import { ProfileEngine } from '../src/main/profiles/engine'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'
import { MemoryResolutionBackend, ResolutionService } from '../src/main/screen/resolution'
import {
  addInclude,
  autoPreamp,
  createDefaultFootEqFile,
  EAPO_BACKUP_FILE,
  EAPO_INCLUDE_LINE,
  eapoText,
  EQ_BUILTIN,
  EQ_BUILTIN_IDS,
  endpointGuid,
  FOOTEQ_FILE,
  footEqFileSchema,
  hasInclude,
  maxBoostDb,
  removeInclude,
  totalGainDb
} from '../src/shared/footeq'
import { emptyProfile, PROFILES_FILE, profileSettingsSchema } from '../src/shared/profiles'

let dir: string
let eapoDir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-footeq-'))
  eapoDir = path.join(dir, 'EqualizerAPO', 'config')
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const USER_CONFIG = 'Preamp: -2 dB\r\nInclude: example.txt\r\n# my own EQ\r\nFilter: ON PK Fc 1000 Hz Gain 1 dB Q 1\r\n'

// ---- config.txt ---------------------------------------------------------------------------------------

describe('the Include line', () => {
  it('is added once at the end, keeping CRLF, and adding again changes nothing', () => {
    const a = addInclude(USER_CONFIG)
    expect(a.changed).toBe(true)
    expect(a.text).toBe(`${USER_CONFIG}Include: vizor.txt\r\n`)
    const b = addInclude(a.text)
    expect(b.changed).toBe(false)
    expect(b.text).toBe(a.text)
  })

  it('keeps LF files LF and adds a line break when the last line has none', () => {
    expect(addInclude('Preamp: 0 dB\nFilter: ON PK Fc 50 Hz Gain 1 dB Q 1').text).toBe('Preamp: 0 dB\nFilter: ON PK Fc 50 Hz Gain 1 dB Q 1\nInclude: vizor.txt\n')
    expect(addInclude('').text).toBe('Include: vizor.txt\r\n')
  })

  it('is removed exactly: the rest of the file is byte for byte the same, and removing again changes nothing', () => {
    const added = addInclude(USER_CONFIG).text
    const r = removeInclude(added)
    expect(r.changed).toBe(true)
    expect(r.text).toBe(USER_CONFIG)
    expect(removeInclude(r.text)).toEqual({ text: USER_CONFIG, changed: false })
  })

  it('removes only exactly that line, not other includes or a commented copy', () => {
    const text = 'Include: vizor2.txt\n# Include: vizor.txt\n  include:  VIZOR.TXT  \nInclude: example.txt\n'
    expect(hasInclude(text)).toBe(true)
    expect(removeInclude(text).text).toBe('Include: vizor2.txt\n# Include: vizor.txt\nInclude: example.txt\n')
  })

  it('removes the line when it is the last one without a line break', () => {
    expect(removeInclude('Preamp: 0 dB\r\nInclude: vizor.txt').text).toBe('Preamp: 0 dB\r\n')
  })
})

// ---- presets → EAPO text ------------------------------------------------------------------------------

describe('presets', () => {
  it('flat is the empty text', () => {
    expect(eapoText('flat', [], null)).toBe('')
    expect(eapoText('custom', [], null)).toBe('')
  })

  it('footsteps: low cut below 120 Hz, presence and detail boosted, preamp negative', () => {
    const text = eapoText('footsteps', [], null)
    const lines = text.split('\r\n')
    expect(lines.filter((l) => !l.startsWith('#'))).toEqual([
      'Device: all',
      `Preamp: ${autoPreamp(EQ_BUILTIN.footsteps)} dB`,
      'Filter: ON LSC Fc 120 Hz Gain -4 dB Q 0.7',
      'Filter: ON PK Fc 3000 Hz Gain 3 dB Q 1',
      'Filter: ON PK Fc 7000 Hz Gain 3 dB Q 1.4',
      ''
    ])
    expect(totalGainDb(EQ_BUILTIN.footsteps, 50)).toBeLessThan(-3)
    expect(totalGainDb(EQ_BUILTIN.footsteps, 3000)).toBeGreaterThan(2.5)
    expect(totalGainDb(EQ_BUILTIN.footsteps, 7000)).toBeGreaterThan(2.5)
    expect(autoPreamp(EQ_BUILTIN.footsteps)).toBeLessThan(0)
  })

  it('every built-in preset ends up at or below 0 dB after its preamp (no clipping)', () => {
    for (const id of EQ_BUILTIN_IDS) {
      const bands = EQ_BUILTIN[id]
      expect(maxBoostDb(bands) + autoPreamp(bands)).toBeLessThanOrEqual(0)
    }
    expect(autoPreamp(EQ_BUILTIN.night)).toBe(0)
    expect(autoPreamp([{ type: 'peak', hz: 1000, db: 6, q: 1 }])).toBe(-6)
  })

  it('a device limits the preset with its GUID and ends with Device: all', () => {
    const guid = '{8e8e3b8a-1111-2222-3333-444455556666}'
    const text = eapoText('voice', [], { id: `{0.0.0.00000000}.${guid}`, name: 'Headphones (USB)' })
    const lines = text.trimEnd().split('\r\n')
    expect(lines).toContain(`Device: ${guid}`)
    expect(lines.at(-1)).toBe('Device: all')
    expect(lines.indexOf(`Device: ${guid}`)).toBeLessThan(lines.findIndex((l) => l.startsWith('Preamp:')))
    expect(endpointGuid('not an id')).toBeNull()
    expect(() => eapoText('voice', [], { id: 'nope', name: 'x' })).toThrow()
  })

  it('custom bands are written as they are, shelves as LSC/HSC with Q', () => {
    const text = eapoText('custom', [{ type: 'highshelf', hz: 8000, db: -2.5, q: 0.71 }], null)
    expect(text).toContain('Filter: ON HSC Fc 8000 Hz Gain -2.5 dB Q 0.71\r\n')
    expect(text).toContain('Preamp: 0 dB\r\n')
  })
})

// ---- finding EAPO ---------------------------------------------------------------------------------------

describe('reg.exe output', () => {
  it('reads ConfigPath and the device GUIDs', () => {
    const out = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\EqualizerAPO\r\n    ConfigPath    REG_SZ    C:\\Program Files\\EqualizerAPO\\config\r\n\r\n'
    expect(parseRegValue(out, 'ConfigPath')).toBe('C:\\Program Files\\EqualizerAPO\\config')
    expect(parseRegValue(out, 'InstallPath')).toBeNull()
    const keys = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\EqualizerAPO\\Child APOs\\{8E8E3B8A-1111-2222-3333-444455556666}\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\EqualizerAPO\\Child APOs\\{aaaaaaaa-1111-2222-3333-444455556666}\r\n'
    expect(parseGuidSubkeys(keys)).toEqual(['{8e8e3b8a-1111-2222-3333-444455556666}', '{aaaaaaaa-1111-2222-3333-444455556666}'])
  })
})

// ---- the service -------------------------------------------------------------------------------------

const HEADPHONES = { id: '{0.0.0.00000000}.{8e8e3b8a-1111-2222-3333-444455556666}', name: 'Headphones (USB Audio)' }
const SPEAKERS = { id: '{0.0.0.00000000}.{aaaaaaaa-1111-2222-3333-444455556666}', name: 'Speakers (Realtek)' }

function seedEapo(): void {
  fs.mkdirSync(eapoDir, { recursive: true })
  fs.writeFileSync(path.join(eapoDir, 'config.txt'), USER_CONFIG)
}

function service(finder: EapoFinder = fakeEapoFinder(eapoDir, () => ['{8e8e3b8a-1111-2222-3333-444455556666}']), output = new MemoryOutputDeviceBackend([HEADPHONES, SPEAKERS])): FootEqService {
  return new FootEqService({ filePath: path.join(dir, FOOTEQ_FILE), finder, output, safeMode: true, log: () => undefined })
}

const config = (): string => fs.readFileSync(path.join(eapoDir, 'config.txt'), 'utf8')
const vizorTxt = (): string => fs.readFileSync(path.join(eapoDir, 'vizor.txt'), 'utf8')

describe('FootEqService', () => {
  it('says EAPO is missing and refuses to connect, with the reason', async () => {
    const svc = service(fakeEapoFinder(null, () => []))
    const s = await svc.state()
    expect(s.eapo.status).toBe('missing')
    await expect(svc.connect()).rejects.toThrow(/not installed/)
  })

  it('writes nothing in the EAPO folder before Connect, even when a preset is chosen', async () => {
    seedEapo()
    const svc = service()
    await svc.choose('footsteps')
    expect(config()).toBe(USER_CONFIG)
    expect(fs.existsSync(path.join(eapoDir, 'vizor.txt'))).toBe(false)
  })

  it('connect: vizor.txt with the preset, a copy of config.txt, one line added; twice is the same', async () => {
    seedEapo()
    const svc = service()
    await svc.choose('footsteps')
    const s = await svc.connect()
    expect(s.includePresent).toBe(true)
    expect(config()).toBe(`${USER_CONFIG}${EAPO_INCLUDE_LINE}\r\n`)
    expect(fs.readFileSync(path.join(eapoDir, EAPO_BACKUP_FILE), 'utf8')).toBe(USER_CONFIG)
    expect(vizorTxt()).toBe(eapoText('footsteps', [], null))
    await svc.connect()
    expect(config()).toBe(`${USER_CONFIG}${EAPO_INCLUDE_LINE}\r\n`)
    expect(fs.readFileSync(path.join(eapoDir, EAPO_BACKUP_FILE), 'utf8')).toBe(USER_CONFIG)
  })

  it('a preset, custom bands or a device chosen while connected are written to vizor.txt', async () => {
    seedEapo()
    const svc = service()
    await svc.connect()
    expect(vizorTxt()).toBe('')
    await svc.choose('custom')
    await svc.update({ custom: [{ type: 'peak', hz: 2500, db: 4, q: 2 }], device: HEADPHONES })
    expect(vizorTxt()).toContain('Filter: ON PK Fc 2500 Hz Gain 4 dB Q 2')
    expect(vizorTxt()).toContain('Device: {8e8e3b8a-1111-2222-3333-444455556666}')
  })

  it('disconnect removes exactly the line and empties vizor.txt; config.txt is as before', async () => {
    seedEapo()
    const svc = service()
    await svc.choose('voice')
    await svc.connect()
    const s = await svc.disconnect()
    expect(config()).toBe(USER_CONFIG)
    expect(vizorTxt()).toBe('')
    expect(s.file.connected).toBe(false)
    expect(s.includePresent).toBe(false)
    await svc.disconnect()
    expect(config()).toBe(USER_CONFIG)
  })

  it('says whether EAPO is set up on the default device: yes, no, or cannot tell', async () => {
    seedEapo()
    expect((await service().state()).eapo.device).toMatchObject({ status: 'yes', name: 'Headphones (USB Audio)' })
    expect((await service(undefined, new MemoryOutputDeviceBackend([SPEAKERS, HEADPHONES])).state()).eapo.device.status).toBe('no')
    const broken = new MemoryOutputDeviceBackend([HEADPHONES])
    broken.failWith = 'PowerShell failed'
    const d = (await service(undefined, broken).state()).eapo.device
    expect(d.status).toBe('unknown')
    expect(d.why).toMatch(/PowerShell failed/)
  })

  it('reports an unreadable footeq.json and refuses changes until it is reset', async () => {
    seedEapo()
    fs.writeFileSync(path.join(dir, FOOTEQ_FILE), '{ nope')
    const svc = service()
    expect((await svc.state()).loadError).not.toBeNull()
    await expect(svc.choose('voice')).rejects.toThrow(/footeq.json/)
    expect((await svc.resetBroken()).loadError).toBeNull()
  })

  it('the default file is valid', () => {
    expect(footEqFileSchema.parse(createDefaultFootEqFile()).active).toBe('flat')
  })
})

// ---- the game profile step -------------------------------------------------------------------------------

const unused = (): never => {
  throw new Error('not used in this test')
}
const color = { state: unused, applyLook: unused, setFilterOn: unused, loadProfile: unused, setMode: unused, setParams: unused, setEye: unused } as unknown as ColorLike
const mic: MicLike = { settings: unused, setPreset: unused, restoreSettings: unused }
const boost: BoostLike = { boostOn: unused, config: unused, apply: unused, restoreRunning: unused }
const voice = { isRunning: unused, effects: unused, setPreset: unused, setEffects: unused, start: unused, stop: unused } as unknown as VoiceLike

class Journal implements ChangeRecorder {
  entries: (ChangeInput & { id: string })[] = []
  reverts: { target: string; ok: boolean }[] = []
  begin(c: ChangeInput): string {
    const id = `j${this.entries.length}`
    this.entries.push({ ...c, id })
    return id
  }
  applied(): void {}
  failed(): void {}
  discard(): void {}
  reverted(_s: string, target: string, o: { ok: boolean }): void {
    this.reverts.push({ target, ok: o.ok })
  }
  amended(): void {}
}

const GAME = { id: 'cs2', name: 'Counter-Strike 2' }

function boot(journal = new Journal()): { engine: ProfileEngine; eq: FootEqService } {
  const eq = service()
  const resolution = new ResolutionService({ filePath: path.join(dir, 'screen.json'), safeMode: true, backend: new MemoryResolutionBackend(), log: () => undefined })
  const backend = createProfileBackend({ resolution, color, mic, boost, output: new MemoryOutputDeviceBackend([HEADPHONES]), voice, mixer: { snapshot: unused, legacyProfileRelease: unused, legacyProfileHolds: unused }, eq })
  const engine = new ProfileEngine({ filePath: path.join(dir, PROFILES_FILE), backend, recorder: journal, now: () => new Date('2026-12-07T12:00:00Z'), safeMode: true, log: () => undefined, gateSkipped: () => new Set() })
  return { engine, eq }
}

describe('game profile: eq step', () => {
  it('a profile with no eq key still parses ("Don\'t change")', () => {
    expect(profileSettingsSchema.parse(emptyProfile()).eq).toBeUndefined()
  })

  it('applies the preset at game start and puts the previous one back at exit', async () => {
    seedEapo()
    const { engine, eq } = boot()
    await eq.choose('night')
    await eq.connect()
    engine.set(GAME.id, { ...emptyProfile(), eq: { preset: 'footstepsStrong' } })
    const r = await engine.gameStarted(GAME)
    expect(r).toEqual({ applied: 1, failed: [], busyWith: null })
    expect(eq.activePreset()).toBe('footstepsStrong')
    expect(vizorTxt()).toBe(eapoText('footstepsStrong', [], null))
    expect(engine.state().active?.steps[0]).toMatchObject({ kind: 'eq', before: 'eq night', after: 'eq footstepsStrong' })
    expect(await engine.gameExited(GAME)).toEqual([])
    expect(eq.activePreset()).toBe('night')
    expect(vizorTxt()).toBe(eapoText('night', [], null))
    expect(engine.state().active).toBeNull()
  })

  it('after a crash the next start puts the previous preset back', async () => {
    seedEapo()
    const first = boot()
    await first.eq.connect()
    await first.eq.choose('voice')
    first.engine.set(GAME.id, { ...emptyProfile(), eq: { preset: 'footsteps' } })
    await first.engine.gameStarted(GAME)
    expect(vizorTxt()).toBe(eapoText('footsteps', [], null))
    // The app stops here without the game's exit. Next start:
    const second = boot()
    const r = await second.engine.recoverOnStartup()
    expect(r.problems).toEqual([])
    expect(second.eq.activePreset()).toBe('voice')
    expect(vizorTxt()).toBe(eapoText('voice', [], null))
  })

  it('already as wanted: nothing changed and nothing to put back', async () => {
    seedEapo()
    const { engine, eq } = boot()
    await eq.connect()
    await eq.choose('footsteps')
    engine.set(GAME.id, { ...emptyProfile(), eq: { preset: 'footsteps' } })
    expect(await engine.gameStarted(GAME)).toEqual({ applied: 0, failed: [], busyWith: null })
    expect(engine.state().active).toBeNull()
  })

  it('not connected to EAPO: the step fails with the reason and EAPO\'s folder is untouched', async () => {
    seedEapo()
    const { engine, eq } = boot()
    engine.set(GAME.id, { ...emptyProfile(), eq: { preset: 'footsteps' } })
    const r = await engine.gameStarted(GAME)
    expect(r?.failed).toEqual([{ kind: 'eq', error: expect.stringMatching(/not connected/) as unknown as string }])
    expect(eq.activePreset()).toBe('flat')
    expect(config()).toBe(USER_CONFIG)
    expect(fs.existsSync(path.join(eapoDir, 'vizor.txt'))).toBe(false)
  })
})
