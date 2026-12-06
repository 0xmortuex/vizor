import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STAGED_DIR, applyStagedRestore, buildBackup } from '../src/main/doctor/backup'
import { DATA_FILES } from '../src/main/doctor/data-files'
import { exportContents } from '../src/main/settings-backup/core'
import { parseBackup, SETTINGS_BACKUP_FORMAT, SettingsBackupError } from '../src/main/settings-backup/format'
import { FILE_RULES, looksLikeSecret } from '../src/main/settings-backup/plan'
import { AUTO_BACKUP_DIR, SettingsBackupService, type SettingsBackupDeps } from '../src/main/settings-backup/service'
import { defaultMicFile } from '../src/shared/mic'
import { createDefaultSessionsFile } from '../src/shared/sessions'
import { createDefaultSoundsFile, type SoundsFile } from '../src/shared/sounds'
import { createDefaultProfilesFile } from '../src/shared/profiles'
import { BACKUP_AREAS } from '../src/shared/settings-backup'
import type { AppData } from '../src/shared/schemas'
import { legacyDefaultData, LEGACY_ZAPRET_DIR } from './legacy-data'

let base: string
let dataDir: string
let out: string

const write = (name: string, value: unknown): void => fs.writeFileSync(path.join(dataDir, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2))
const read = (name: string): string => fs.readFileSync(path.join(dataDir, name), 'utf8')

function soundsWithOne(file: string, deviceId: string | null = 'chromium-id-123'): SoundsFile {
  const d = createDefaultSoundsFile()
  return {
    ...d,
    settings: { ...d.settings, cable: { ...d.settings.cable, deviceId, deviceLabel: 'CABLE Input (VB-Audio Virtual Cable)' } },
    sounds: [
      { id: 's1', name: 'Airhorn', categoryId: null, file: { path: file, copied: true }, volume: 1, hotkey: null, loop: false, trimStartMs: null, trimEndMs: null, durationMs: null, color: 'violet', route: 'both', favourite: false }
    ]
  }
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-backup-'))
  dataDir = path.join(base, 'data')
  out = path.join(base, 'out')
  fs.mkdirSync(dataDir)
  fs.mkdirSync(out)
  write('data.json', legacyDefaultData())
  write('mic.json', defaultMicFile())
})
afterEach(() => fs.rmSync(base, { recursive: true, force: true }))

interface Harness {
  svc: SettingsBackupService
  saveTo: { value: string | null }
  openFrom: { value: string | null }
  restarted: { count: number }
}

function harness(over: Partial<SettingsBackupDeps> = {}, dir = dataDir): Harness {
  const saveTo = { value: null as string | null }
  const openFrom = { value: null as string | null }
  const restarted = { count: 0 }
  const svc = new SettingsBackupService({
    dataDir: dir,
    appVersion: '2.4.36',
    safeMode: false,
    now: () => new Date('2026-12-06T10:00:00Z'),
    pickSavePath: () => Promise.resolve(saveTo.value),
    pickOpenPath: () => Promise.resolve(openFrom.value),
    restart: () => void (restarted.count += 1),
    log: () => undefined,
    ...over
  })
  return { svc, saveTo, openFrom, restarted }
}

async function makeBackup(areas = [...BACKUP_AREAS], includeSoundFiles = true): Promise<string> {
  const h = harness()
  h.saveTo.value = path.join(out, `b-${Math.random().toString(36).slice(2)}.vizor-backup.json`)
  const r = await h.svc.exportBackup({ areas, includeSoundFiles })
  expect(r?.path).toBe(h.saveTo.value)
  return h.saveTo.value
}

/** A second PC: its own data folder with its own data.json. */
function otherPc(): string {
  const dir = path.join(base, 'other')
  fs.mkdirSync(dir)
  const d = legacyDefaultData()
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ ...d, settings: { ...d.settings, zapretDir: 'D:\\tools\\zapret', theme: 'dark' }, games: [] }, null, 2))
  return dir
}

describe('the plan', () => {
  it('every data file of data-files.ts has a decision: an area or a reason it is never backed up', () => {
    for (const spec of DATA_FILES) expect(FILE_RULES[spec.name], spec.name).toBeDefined()
    expect(Object.keys(FILE_RULES).sort()).toEqual(DATA_FILES.map((f) => f.name).sort())
  })

  it('per-machine files are excluded', () => {
    for (const name of ['journal.json', 'battery.json', 'devwatch.json', 'health.json', 'isp-evidence.json', 'autotune.json', 'display.json', 'tools.json', 'guide.json', 'bypass-extra.json', 'startup.json']) {
      expect(FILE_RULES[name]?.kind, name).toBe('excluded')
    }
  })

  it('keys that look like secrets are found; ordinary keys are not', () => {
    expect(looksLikeSecret({ a: { accessToken: 'x' } })).toBe('a.accessToken')
    expect(looksLikeSecret({ list: [{ api_key: 'x' }] })).toBe('list.0.api_key')
    expect(looksLikeSecret({ password: 'x' })).toBe('password')
    expect(looksLikeSecret(legacyDefaultData())).toBeNull()
    expect(looksLikeSecret(soundsWithOne('C:\\a.mp3'))).toBeNull()
    expect(looksLikeSecret({ hotkey: 'F1', stopAllHotkey: null, keyword: 'x' })).toBeNull()
  })
})

describe('back up', () => {
  it('writes one hash-protected file with only the ticked areas, never an excluded file', async () => {
    write('journal.json', { version: 1, entries: [] })
    write('sessions.json', createDefaultSessionsFile())
    const file = await makeBackup(['settings', 'audio'])
    const b = JSON.parse(fs.readFileSync(file, 'utf8')) as { format: string; hash: string; files: { name: string }[]; dataParts: string[] }
    expect(b.format).toBe(SETTINGS_BACKUP_FORMAT)
    expect(b.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(b.files.map((f) => f.name).sort()).toEqual(['data.json', 'mic.json'])
    expect(b.dataParts).toEqual(['settings'])
  })

  it('history is only included when ticked', async () => {
    write('sessions.json', createDefaultSessionsFile())
    const without = JSON.parse(fs.readFileSync(await makeBackup(BACKUP_AREAS.filter((a) => a !== 'history')), 'utf8')) as { files: { name: string }[] }
    expect(without.files.some((f) => f.name === 'sessions.json')).toBe(false)
    const withIt = JSON.parse(fs.readFileSync(await makeBackup(), 'utf8')) as { files: { name: string }[] }
    expect(withIt.files.some((f) => f.name === 'sessions.json')).toBe(true)
  })

  it('unticked parts of data.json are the defaults of a new install, not this PC\'s data', () => {
    const d = legacyDefaultData()
    const texts = new Map<string, string | null>([['data.json', JSON.stringify({ ...d, crosshairs: [] }, null, 2)]])
    const c = exportContents(texts, ['crosshairs'])
    const exported = JSON.parse(c.files[0]?.content ?? '{}') as AppData
    expect(c.dataParts).toEqual(['crosshairs'])
    expect(exported.games).toEqual([])
    expect(exported.settings.pingTargets.some((p) => p.host === 'roblox.com')).toBe(false)
  })

  it('a NUL-filled (torn) file does not block the backup: it is left out and named as damaged', async () => {
    write('sessions.json', '\0'.repeat(4096))
    const h = harness()
    h.saveTo.value = path.join(out, 'b.vizor-backup.json')
    const r = await h.svc.exportBackup({ areas: [...BACKUP_AREAS], includeSoundFiles: false })
    expect(r?.files.sort()).toEqual(['data.json', 'mic.json'])
    expect(r?.leftOut).toEqual([expect.objectContaining({ name: 'sessions.json', kind: 'damaged' })])
    expect(r?.leftOut[0]?.reason).toMatch(/only zero bytes/)
    // The damaged file is left exactly as it was.
    expect(read('sessions.json')).toBe('\0'.repeat(4096))
  })

  it('a file whose JSON has a token-like key is never in the backup', async () => {
    // The schemas are strict, so such a key also makes the file invalid; either reason keeps it out.
    write('quick.json', { version: 1, hotkeys: {}, authToken: 'abc' })
    const h = harness()
    h.saveTo.value = path.join(out, 'q.vizor-backup.json')
    const res = await h.svc.exportBackup({ areas: ['settings'], includeSoundFiles: false })
    expect(res?.files).not.toContain('quick.json')
    expect(res?.leftOut.map((l) => l.name)).toEqual(['quick.json'])
    expect(fs.readFileSync(h.saveTo.value, 'utf8')).not.toContain('authToken')
  })

  it('blanks per-machine fields: device ids and undo records', async () => {
    const audio = path.join(base, 'airhorn.mp3')
    fs.writeFileSync(audio, Buffer.from('ID3 fake mp3 bytes'))
    write('sounds.json', soundsWithOne(audio))
    write('game-profiles.json', { ...createDefaultProfilesFile(), active: { gameId: 'g', gameName: 'G', startedAt: 'x', steps: [] } })
    const b = parseBackup(fs.readFileSync(await makeBackup(), 'utf8'), '2.4.36')
    const sounds = JSON.parse(b.files.find((f) => f.name === 'sounds.json')?.content ?? '{}') as SoundsFile
    expect(sounds.settings.cable.deviceId).toBeNull()
    expect(sounds.settings.cable.deviceLabel).toBe('CABLE Input (VB-Audio Virtual Cable)')
    expect(JSON.parse(b.files.find((f) => f.name === 'game-profiles.json')?.content ?? '{}').active).toBeNull()
    expect(b.soundFiles).toHaveLength(1)
  })

  it('cancelling the dialog writes nothing', async () => {
    expect(await harness().svc.exportBackup({ areas: ['settings'], includeSoundFiles: false })).toBeNull()
    expect(fs.readdirSync(out)).toEqual([])
  })
})

describe('restore', () => {
  it('round trip to another PC: preview, auto-backup, staged, applied at the next start', async () => {
    const audio = path.join(base, 'airhorn.mp3')
    fs.writeFileSync(audio, Buffer.from('ID3 fake mp3 bytes'))
    write('sounds.json', soundsWithOne(audio))
    const file = await makeBackup()

    const other = otherPc()
    const before = fs.readFileSync(path.join(other, 'data.json'), 'utf8')
    const h = harness({}, other)
    h.openFrom.value = file
    const p = await h.svc.preview()
    expect(p?.appVersion).toBe('2.4.36')
    expect(p?.areas.map((a) => a.area)).toEqual(['settings', 'games', 'crosshairs', 'audio', 'sounds'])
    expect(p?.areas.find((a) => a.area === 'settings')?.files[0]?.change).toBe('replaced')
    expect(p?.notInBackup).toEqual(['screen', 'history'])
    // The preview changed nothing.
    expect(fs.readFileSync(path.join(other, 'data.json'), 'utf8')).toBe(before)

    const r = h.svc.apply(p?.id ?? '', [...BACKUP_AREAS])
    expect(r.canRestart).toBe(true)
    expect(r.soundFilesAdded).toBe(1)
    expect(r.files.sort()).toEqual(['data.json', 'mic.json', 'sounds.json'])
    // Automatic backup of the current data, in the data folder.
    expect(path.dirname(r.autoBackupPath)).toBe(path.join(other, AUTO_BACKUP_DIR))
    const auto = parseBackup(fs.readFileSync(r.autoBackupPath, 'utf8'), '2.4.36')
    expect(auto.files.find((f) => f.name === 'data.json')?.content).toBe(before)
    // Live files untouched until the next start.
    expect(fs.readFileSync(path.join(other, 'data.json'), 'utf8')).toBe(before)
    expect(fs.existsSync(path.join(other, STAGED_DIR))).toBe(true)
    h.svc.restart()
    expect(h.restarted.count).toBe(1)

    applyStagedRestore(other, () => 5)
    const restored = JSON.parse(fs.readFileSync(path.join(other, 'data.json'), 'utf8')) as AppData
    expect(restored.settings.theme).toBe(legacyDefaultData().settings.theme)
    expect(restored.games).toEqual(legacyDefaultData().games)
    // A folder on THIS PC stays this PC's.
    expect(restored.settings.zapretDir).toBe('D:\\tools\\zapret')
    expect(restored.settings.zapretDir).not.toBe(LEGACY_ZAPRET_DIR)
    const sounds = JSON.parse(fs.readFileSync(path.join(other, 'sounds.json'), 'utf8')) as SoundsFile
    const placed = sounds.sounds[0]?.file
    expect(placed?.copied).toBe(true)
    expect(path.dirname(placed?.path ?? '')).toBe(path.join(other, 'sounds', 'files'))
    expect(fs.readFileSync(placed?.path ?? '', 'utf8')).toBe('ID3 fake mp3 bytes')
    expect(sounds.settings.cable.deviceId).toBeNull()
    // The auto-backup is never removed.
    expect(fs.existsSync(r.autoBackupPath)).toBe(true)
  })

  it('without the sound files, a sound keeps its path but is no longer an owned copy', async () => {
    write('sounds.json', soundsWithOne('C:\\Elsewhere\\Vizor\\sounds\\files\\s1.mp3'))
    const file = await makeBackup(['sounds'], false)
    const other = otherPc()
    const h = harness({}, other)
    h.openFrom.value = file
    const p = await h.svc.preview()
    h.svc.apply(p?.id ?? '', ['sounds'])
    applyStagedRestore(other)
    const s = JSON.parse(fs.readFileSync(path.join(other, 'sounds.json'), 'utf8')) as SoundsFile
    expect(s.sounds[0]?.file).toEqual({ path: 'C:\\Elsewhere\\Vizor\\sounds\\files\\s1.mp3', copied: false })
  })

  it('only the areas ticked at restore are restored', async () => {
    const file = await makeBackup()
    const other = otherPc()
    const h = harness({}, other)
    h.openFrom.value = file
    const p = await h.svc.preview()
    const r = h.svc.apply(p?.id ?? '', ['audio'])
    expect(r.files).toEqual(['mic.json'])
  })

  it('an undo record on this PC is kept, never replaced by the backup', async () => {
    write('game-profiles.json', createDefaultProfilesFile())
    const file = await makeBackup(['games'])
    const active = { gameId: 'g', gameName: 'G', startedAt: '2026-12-06T09:00:00Z', steps: [] }
    write('game-profiles.json', { ...createDefaultProfilesFile(), active })
    const h = harness()
    h.openFrom.value = file
    const p = await h.svc.preview()
    expect(p?.areas.find((a) => a.area === 'games')?.files.find((f) => f.name === 'game-profiles.json')?.change).toBe('identical')
  })

  it('a backup from a NEWER Vizor is refused with a clear message', async () => {
    const file = await makeBackup()
    const h = harness({ appVersion: '2.4.0' })
    h.openFrom.value = file
    await expect(h.svc.preview()).rejects.toThrow(/made by Vizor 2\.4\.36, which is newer than this Vizor \(2\.4\.0\)/)
  })

  it('a file inside written by a newer file version is refused, naming it', async () => {
    const file = await makeBackup()
    const b = JSON.parse(fs.readFileSync(file, 'utf8')) as { files: { name: string; content: string; sha256: string }[] }
    // Re-made with the real serializer so the hashes are right.
    const mic = JSON.parse(b.files.find((f) => f.name === 'mic.json')?.content ?? '{}') as { version: number }
    mic.version = 99
    const { serializeBackup } = await import('../src/main/settings-backup/format')
    const { text } = serializeBackup({
      appVersion: '2.4.36',
      now: new Date(),
      areas: ['audio'],
      dataParts: [],
      files: [{ name: 'mic.json', areas: ['audio'], content: JSON.stringify(mic) }],
      soundFiles: []
    })
    fs.writeFileSync(file, text)
    const h = harness()
    h.openFrom.value = file
    await expect(h.svc.preview()).rejects.toThrow(/mic\.json.*newer Vizor/)
  })

  it('one corrupt file inside: nothing is written at all, and the error names the file', async () => {
    const { serializeBackup } = await import('../src/main/settings-backup/format')
    const d = legacyDefaultData()
    const { text } = serializeBackup({
      appVersion: '2.4.36',
      now: new Date(),
      areas: ['settings', 'audio'],
      dataParts: ['settings'],
      files: [
        { name: 'data.json', areas: ['settings'], content: JSON.stringify({ ...d, settings: { ...d.settings, theme: 'dark' } }) },
        { name: 'mic.json', areas: ['audio'], content: '{"version":1,"app":{}}' }
      ],
      soundFiles: []
    })
    const file = path.join(out, 'bad.vizor-backup.json')
    fs.writeFileSync(file, text)
    const listing = fs.readdirSync(dataDir).sort()
    const before = read('data.json')
    const h = harness()
    h.openFrom.value = file
    await expect(h.svc.preview()).rejects.toThrow(/Nothing was restored: mic\.json/)
    expect(fs.readdirSync(dataDir).sort()).toEqual(listing)
    expect(read('data.json')).toBe(before)
    expect(fs.existsSync(path.join(dataDir, AUTO_BACKUP_DIR))).toBe(false)
  })

  it('a damaged or edited backup is refused by its hash', async () => {
    const file = await makeBackup()
    const text = fs.readFileSync(file, 'utf8').replace('"2026-12-06T10:00:00.000Z"', '"2026-12-07T10:00:00.000Z"')
    fs.writeFileSync(file, text)
    const h = harness()
    h.openFrom.value = file
    await expect(h.svc.preview()).rejects.toThrow(SettingsBackupError)
  })

  it('an older .gcc-backup.json from the Doctor is still read, without its per-machine files', async () => {
    const mic = JSON.stringify({ ...defaultMicFile(), app: { ...defaultMicFile().app, startMinimised: true } }, null, 2)
    const { text } = buildBackup({
      files: [
        { name: 'mic.json', content: mic },
        { name: 'journal.json', content: JSON.stringify({ version: 1, entries: [] }) }
      ],
      appVersion: '2.4.30',
      now: new Date('2026-11-01T00:00:00Z')
    })
    const file = path.join(out, 'old.gcc-backup.json')
    fs.writeFileSync(file, text)
    const h = harness()
    h.openFrom.value = file
    const p = await h.svc.preview()
    expect(p?.olderApp).toBe(true)
    expect(p?.areas.map((a) => a.area)).toEqual(['audio'])
    const r = h.svc.apply(p?.id ?? '', ['audio'])
    expect(r.files).toEqual(['mic.json'])
  })

  it('a stale preview id and an identical backup are refused', async () => {
    const file = await makeBackup()
    const h = harness()
    h.openFrom.value = file
    const first = await h.svc.preview()
    const second = await h.svc.preview()
    expect(() => h.svc.apply(first?.id ?? '', [...BACKUP_AREAS])).toThrow(/out of date/)
    expect(() => h.svc.apply(second?.id ?? '', [...BACKUP_AREAS])).toThrow(/already the same/)
    expect(fs.existsSync(path.join(dataDir, AUTO_BACKUP_DIR))).toBe(false)
  })

  it('safe mode never restarts', async () => {
    const h = harness({ safeMode: true })
    expect(() => h.svc.restart()).toThrow(/Safe mode/)
    expect(h.restarted.count).toBe(0)
  })
})

describe('inventory', () => {
  it('lists every data file with size, version and hash, and why the excluded ones are left out', () => {
    write('sessions.json', '\0\0\0')
    const inv = harness().svc.inventory()
    expect(inv.files).toHaveLength(DATA_FILES.length)
    const data = inv.files.find((f) => f.name === 'data.json')
    expect(data?.version).toBe(3)
    expect(data?.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(inv.files.find((f) => f.name === 'journal.json')?.excludedReason).toMatch(/change history/)
    expect(inv.files.find((f) => f.name === 'sessions.json')?.problem).toMatch(/only zero bytes/)
    expect(inv.areas.find((a) => a.area === 'settings')?.present).toBe(true)
    expect(inv.areas.find((a) => a.area === 'screen')?.present).toBe(false)
    expect(inv.neverIncluded.some((n) => n.what === 'helper-session.json')).toBe(true)
  })
})
