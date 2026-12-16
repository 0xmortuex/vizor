import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAppData, migrateV3ToV4 } from '../src/main/data-migration'
import { InvalidDataFileError } from '../src/main/json-file'
import { createDefaultData, DataStore } from '../src/main/store'
import { ROBLOX_PRESET_ARGS } from '../src/main/bypass/winws-args'
import { appDataSchema, appDataV3Schema, type AppDataV3 } from '../src/shared/schemas'
import { liveProfileId } from '../src/shared/zapret'
import { legacyDefaultData, legacyDiscordProfile } from './legacy-data'

const tmpDirs: string[] = []
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-migrate-'))
  tmpDirs.push(d)
  return d
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

/** What a data.json written before the library looked like (version 1, no library, no presetId). */
function v1Json(): string {
  const d = legacyDefaultData()
  const settings: Record<string, unknown> = { ...d.settings }
  delete settings['crosshair']
  return JSON.stringify({ version: 1, settings, bypassProfiles: [...d.bypassProfiles, legacyDiscordProfile()], games: d.games }, null, 2)
}

/** What a data.json written after the library but before the crosshair section looked like (version 2). */
function v2Json(): string {
  const d = legacyDefaultData()
  const settings: Record<string, unknown> = { ...d.settings }
  delete settings['crosshair']
  return JSON.stringify({ version: 2, settings, bypassProfiles: [...d.bypassProfiles, legacyDiscordProfile()], games: d.games, library: { confirmedExes: { roblox: 'RobloxPlayerBeta.exe' } } }, null, 2)
}

/** A version 3 file: the current shape, with the built-in Discord profile. */
function v3(over: Partial<AppDataV3> = {}): AppDataV3 {
  const d = legacyDefaultData()
  return appDataV3Schema.parse({ ...d, version: 3, bypassProfiles: [...d.bypassProfiles, legacyDiscordProfile()], ...over })
}

describe('data.json migration, version 1 to 4', () => {
  it('adds the library and the crosshair section, keeps everything else, and backs up the old file byte for byte', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    const original = v1Json()
    fs.writeFileSync(file, original)

    const r = loadAppData(file)
    expect(r?.migratedFrom).toBe(1)
    expect(r?.backupPath).toBe(`${file}.v1.bak`)
    expect(fs.readFileSync(`${file}.v1.bak`, 'utf8')).toBe(original)

    const onDisk = appDataSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    expect(onDisk.version).toBe(4)
    expect(onDisk.library).toEqual({ confirmedExes: {} })
    expect(onDisk.crosshairs).toEqual([])
    expect(onDisk.settings.crosshair).toEqual(legacyDefaultData().settings.crosshair)
    const before = JSON.parse(original) as ReturnType<typeof createDefaultData>
    expect({ ...onDisk.settings, crosshair: undefined }).toEqual({ ...before.settings, crosshair: undefined })
    expect(onDisk.games).toEqual(before.games)
    expect(onDisk.bypassProfiles).toEqual(before.bypassProfiles.filter((p) => p.id !== 'discord'))
  })

  it('does not run again on a current file and does not touch it', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    fs.writeFileSync(file, JSON.stringify(legacyDefaultData(), null, 2))
    const before = fs.readFileSync(file)
    const r = loadAppData(file)
    expect(r?.migratedFrom).toBeNull()
    expect(fs.readFileSync(file).equals(before)).toBe(true)
    expect(fs.existsSync(`${file}.v1.bak`)).toBe(false)
  })

  it('never overwrites an earlier backup', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    fs.writeFileSync(`${file}.v1.bak`, 'older backup')
    fs.writeFileSync(file, v1Json())
    const r = loadAppData(file, () => 1234)
    expect(r?.backupPath).toBe(`${file}.v1-1234.bak`)
    expect(fs.readFileSync(`${file}.v1.bak`, 'utf8')).toBe('older backup')
  })

  it('leaves an invalid version 1 file alone and raises', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    const broken = JSON.stringify({ version: 1, settings: {}, bypassProfiles: [], games: [] })
    fs.writeFileSync(file, broken)
    expect(() => loadAppData(file)).toThrow(InvalidDataFileError)
    expect(fs.readFileSync(file, 'utf8')).toBe(broken)
    expect(fs.existsSync(`${file}.v1.bak`)).toBe(false)
  })

  it('raises for an unknown version and for text that is not JSON', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    fs.writeFileSync(file, JSON.stringify({ ...legacyDefaultData(), version: 5 }))
    expect(() => loadAppData(file)).toThrow(/version/)
    fs.writeFileSync(file, 'nope')
    expect(() => loadAppData(file)).toThrow(/not JSON/)
  })

  it('version 2 gets default crosshair settings and an empty crosshair list, keeps the library, and is backed up as .v2.bak', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    const original = v2Json()
    fs.writeFileSync(file, original)
    const r = loadAppData(file)
    expect(r?.migratedFrom).toBe(2)
    expect(r?.backupPath).toBe(`${file}.v2.bak`)
    expect(fs.readFileSync(`${file}.v2.bak`, 'utf8')).toBe(original)
    expect(fs.existsSync(`${file}.v1.bak`)).toBe(false)
    const onDisk = appDataSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    expect(onDisk.version).toBe(4)
    expect(onDisk.library.confirmedExes).toEqual({ roblox: 'RobloxPlayerBeta.exe' })
    expect(onDisk.crosshairs).toEqual([])
    expect(onDisk.settings.crosshair).toEqual({ hotkey: 'CommandOrControl+Shift+X', defaultPresetId: null, displayId: null, offsetX: 0, offsetY: 0 })
    // the next open does not migrate again and leaves the file alone
    const before = fs.readFileSync(file)
    expect(loadAppData(file)?.migratedFrom).toBeNull()
    expect(fs.readFileSync(file).equals(before)).toBe(true)
  })

  it('leaves an invalid version 2 file alone and raises', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    const broken = JSON.stringify({ version: 2, settings: {}, bypassProfiles: [], games: [], library: { confirmedExes: {} } })
    fs.writeFileSync(file, broken)
    expect(() => loadAppData(file)).toThrow(InvalidDataFileError)
    expect(fs.readFileSync(file, 'utf8')).toBe(broken)
    expect(fs.existsSync(`${file}.v2.bak`)).toBe(false)
  })

  it('returns null when there is no file', () => {
    expect(loadAppData(path.join(tmp(), 'data.json'))).toBeNull()
  })

  it('DataStore.open migrates, reports it, and the next open is quiet', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    fs.writeFileSync(file, v1Json())
    const told: [number, string][] = []
    const store = DataStore.open(file, () => legacyDefaultData(), (from, backup) => told.push([from, backup]))
    expect(store.get().version).toBe(4)
    expect(told).toEqual([[1, `${file}.v1.bak`]])
    const again: unknown[] = []
    DataStore.open(file, () => legacyDefaultData(), (...a) => again.push(a))
    expect(again).toEqual([])
  })

  it('a migrated profile list still accepts presetId on new games', () => {
    const d = legacyDefaultData()
    const g = d.games[0]
    expect(g).toBeDefined()
    expect(appDataSchema.safeParse({ ...d, games: [{ ...g, presetId: 'roblox' }] }).success).toBe(true)
    expect(appDataSchema.safeParse({ ...d, games: [{ ...g, presetId: 'Bad Id' }] }).success).toBe(false)
  })
})

describe('data.json version 3 to 4: one bypass profile for Roblox and Discord', () => {
  const custom = { id: 'custom', name: 'Mine', args: ['--wf-tcp=443'], builtIn: false }
  const game = legacyDefaultData().games[0] as AppDataV3['games'][number]

  it('with the Roblox profile there: the built-in Discord one goes, games on it move to Roblox, the owner\'s name stays', () => {
    const d = migrateV3ToV4(v3({ games: [{ ...game, id: 'g1', exe: 'a.exe', bypassProfileId: 'discord' }, { ...game, id: 'g2', exe: 'b.exe', bypassProfileId: 'roblox' }] }))
    expect(d.version).toBe(4)
    expect(d.bypassProfiles.map((p) => [p.id, p.name])).toEqual([['roblox', 'Roblox (owner preset)']])
    expect(d.games.map((g) => g.bypassProfileId)).toEqual(['roblox', 'roblox'])
  })

  it('without one: the Roblox preset takes the Discord profile\'s place, built in, named "Roblox + Discord"', () => {
    const d = migrateV3ToV4(v3({ bypassProfiles: [custom, legacyDiscordProfile()], games: [{ ...game, bypassProfileId: 'discord' }] }))
    expect(d.bypassProfiles).toEqual([custom, { id: 'roblox', name: 'Roblox + Discord', args: [...ROBLOX_PRESET_ARGS], builtIn: true }])
    expect(d.games[0]?.bypassProfileId).toBe('roblox')
  })

  it('a profile the owner made is never removed; the stock "Roblox" name is renamed', () => {
    const roblox = { id: 'roblox', name: 'Roblox', args: [...ROBLOX_PRESET_ARGS], builtIn: false }
    const d = migrateV3ToV4(v3({ bypassProfiles: [roblox, custom, legacyDiscordProfile()] }))
    expect(d.bypassProfiles).toEqual([{ ...roblox, name: 'Roblox + Discord' }, custom])
    // a "discord" id that is not the built-in profile stays, and so do games on it
    const mine = { ...custom, id: 'discord' }
    const kept = migrateV3ToV4(v3({ bypassProfiles: [roblox, mine], games: [{ ...game, bypassProfileId: 'discord' }] }))
    expect(kept.bypassProfiles.map((p) => p.id)).toEqual(['roblox', 'discord'])
    expect(kept.games[0]?.bypassProfileId).toBe('discord')
  })

  it('loadAppData migrates a version 3 file with a .v3.bak backup, and the next open is quiet', () => {
    const dir = tmp()
    const file = path.join(dir, 'data.json')
    const original = JSON.stringify(v3(), null, 2)
    fs.writeFileSync(file, original)
    const r = loadAppData(file)
    expect(r?.migratedFrom).toBe(3)
    expect(fs.readFileSync(`${file}.v3.bak`, 'utf8')).toBe(original)
    const onDisk = appDataSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    expect(onDisk.bypassProfiles.map((p) => p.id)).toEqual(['roblox'])
    expect(loadAppData(file)?.migratedFrom).toBeNull()
  })

  it('a new install starts with the one default profile', () => {
    expect(createDefaultData('C:\\z').bypassProfiles).toEqual([{ id: 'roblox', name: 'Roblox + Discord', args: [...ROBLOX_PRESET_ARGS], builtIn: true }])
  })
})

describe('liveProfileId: a scene or sign-in task made before version 4 may name the removed Discord profile', () => {
  it('"discord" means the default profile only when there is no "discord" profile and the default exists', () => {
    expect(liveProfileId('discord', ['roblox', 'custom'])).toBe('roblox')
    expect(liveProfileId('discord', ['discord', 'roblox'])).toBe('discord')
    expect(liveProfileId('discord', ['custom'])).toBe('discord')
    expect(liveProfileId('custom', ['roblox'])).toBe('custom')
  })
})
