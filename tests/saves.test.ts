/**
 * saves: game save backups. The Ludusavi list as read, placeholder expansion, matching the person's games,
 * the per-game choice, the keep-5 rotation, and a backup + restore round trip (with the safety copy) on a
 * temp folder through the service in safe mode (a fixture list and fixture save folders).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildSaveIndex,
  copiesToDelete,
  expandSavePath,
  friendlyFolder,
  matchSaveEntry,
  normaliseGameName,
  parseLudusaviManifest,
  SAVE_COPY_FILE,
  savesOnFor,
  segmentMatcher,
  storedPathFor,
  withGameSaveChoice,
  type GameSaves,
  type SaveRoots,
  type SavesSettings
} from '../src/shared/saves'
import { SavesService } from '../src/main/saves/service'
import type { GameProfile } from '../src/shared/schemas'

const MANIFEST = `---
"Elden Ring":
  cloud:
    steam: true
  files:
    "<winAppData>/EldenRing/<storeUserId>":
      tags:
        - save
      when:
        - os: windows
    "<winAppData>/EldenRing/GraphicsConfig.xml":
      tags:
        - config
      when:
        - os: windows
  installDir:
    ELDEN RING: {}
  steam:
    id: 1245620
Linux Only:
  files:
    "<home>/.local/share/linuxonly":
      tags:
        - save
      when:
        - os: linux
          store: steam
  steam:
    id: 5
"'83":
  files:
    "<winLocalAppData>/XV83/Saved/SaveGames/**/*.sav":
      when:
        - os: windows
          store: steam
  steam:
    id: 1059220
Any OS Game:
  files:
    "<base>/saves":
      tags:
        - save
    "<base>/both.ini":
      tags:
        - config
        - save
    "<home>/Saved Games/Any OS/*.dat":
      tags:
        - save
      when:
        - bit: 64
          os: windows
  installDir:
    AnyOS: {}
Settings Only:
  files:
    "<winDocuments>/My Games/SettingsOnly/*.ini":
      tags:
        - config
    "<home>/linux.cfg":
      tags:
        - config
      when:
        - os: linux
"It's ''Quoted''":
  files:
    '<winDocuments>/It''s/save.bin':
      tags:
        - save
`

describe('the save list (Ludusavi manifest)', () => {
  const entries = parseLudusaviManifest(MANIFEST)

  it('keeps only games with a Windows path tagged save or config, with their install folders and Steam id', () => {
    expect(entries.map((e) => e.name)).toEqual(['Elden Ring', 'Any OS Game', 'Settings Only', "It's ''Quoted''"])
    expect(entries[0]).toEqual({ name: 'Elden Ring', steamId: 1245620, installDirs: ['ELDEN RING'], paths: ['<winAppData>/EldenRing/<storeUserId>'], configPaths: ['<winAppData>/EldenRing/GraphicsConfig.xml'] })
    // no `when` = every os; a `when` whose os comes on a later line of the item still counts; tagged both = a save
    expect(entries[1]?.paths).toEqual(['<base>/saves', '<base>/both.ini', '<home>/Saved Games/Any OS/*.dat'])
    expect(entries[1]?.configPaths).toEqual([])
    // settings files only (the Linux one left out)
    expect(entries[2]).toMatchObject({ paths: [], configPaths: ['<winDocuments>/My Games/SettingsOnly/*.ini'] })
    expect(entries[3]?.paths).toEqual(["<winDocuments>/It's/save.bin"])
  })

  it('raises on a line it cannot read', () => {
    expect(() => parseLudusaviManifest('Game:\n  files:\n    "<home>/unclosed:\n')).toThrow(/line 3/)
  })
})

describe('placeholders', () => {
  const roots: SaveRoots = {
    home: 'C:\\Users\\Ada',
    osUserName: 'Ada',
    winAppData: 'C:\\Users\\Ada\\AppData\\Roaming',
    winLocalAppData: 'C:\\Users\\Ada\\AppData\\Local',
    winDocuments: 'D:\\Docs',
    winPublic: 'C:\\Users\\Public',
    winProgramData: 'C:\\ProgramData',
    winDir: 'C:\\Windows',
    base: ['E:\\Games\\Elden Ring', 'F:\\SteamLibrary\\steamapps\\common\\ELDEN RING'],
    root: ['F:\\SteamLibrary']
  }

  it('expands each placeholder to this PC, with / and a wildcard for the store user id', () => {
    expect(expandSavePath('<winAppData>/EldenRing/<storeUserId>', roots, [])).toEqual(['C:/Users/Ada/AppData/Roaming/EldenRing/*'])
    expect(expandSavePath('<winLocalAppData>/Game/x.sav', roots, [])).toEqual(['C:/Users/Ada/AppData/Local/Game/x.sav'])
    expect(expandSavePath('<winDocuments>/My Games/<game>', roots, ['Skyrim'])).toEqual(['D:/Docs/My Games/Skyrim'])
    expect(expandSavePath('<home>/Saved Games/<osUserName>', roots, [])).toEqual(['C:/Users/Ada/Saved Games/Ada'])
    expect(expandSavePath('<winPublic>/G', roots, [])).toEqual(['C:/Users/Public/G'])
    expect(expandSavePath('<winProgramData>/G', roots, [])).toEqual(['C:/ProgramData/G'])
    expect(expandSavePath('<winDir>/G.ini', roots, [])).toEqual(['C:/Windows/G.ini'])
    expect(expandSavePath('<root>/userdata/<storeUserId>/1/remote', roots, [])).toEqual(['F:/SteamLibrary/userdata/*/1/remote'])
  })

  it('<base> gives one path per install folder', () => {
    expect(expandSavePath('<base>/saves', roots, [])).toEqual(['E:/Games/Elden Ring/saves', 'F:/SteamLibrary/steamapps/common/ELDEN RING/saves'])
  })

  it('skips what it cannot resolve or what is not safe', () => {
    expect(expandSavePath('<base>/saves', { ...roots, base: [] }, [])).toEqual([]) // install folder unknown
    expect(expandSavePath('<xdgData>/game', roots, [])).toEqual([]) // not a Windows placeholder
    expect(expandSavePath('Windows', roots, [])).toEqual([]) // not a path
    expect(expandSavePath('<winLocalAppData>/../LocalLow/X', roots, [])).toEqual([]) // climbs
    expect(expandSavePath('<home>', roots, [])).toEqual([]) // the whole home folder
    expect(expandSavePath('<winDocuments>/**', roots, [])).toEqual([]) // all of Documents
    expect(expandSavePath('<base>', roots, [])).toEqual([]) // the whole install folder
    expect(expandSavePath('<winLocalAppData>', { ...roots, winLocalAppData: '' }, [])).toEqual([])
  })

  it('matches glob segments case-insensitively and as whole names', () => {
    expect(segmentMatcher('*.sav')('Slot1.SAV')).toBe(true)
    expect(segmentMatcher('*.sav')('Slot1.sav.bak')).toBe(false)
    expect(segmentMatcher('slot?.dat')('slot2.dat')).toBe(true)
    expect(segmentMatcher('[!a]*')('apple')).toBe(false)
    expect(segmentMatcher('a.b')('axb')).toBe(false) // the dot is literal
  })

  it('stores a file under its drive and shows a folder inside home as a path of names', () => {
    expect(storedPathFor('C:\\Users\\Ada\\AppData\\Roaming\\EldenRing\\ER0000.sl2')).toBe('files/C/Users/Ada/AppData/Roaming/EldenRing/ER0000.sl2')
    expect(friendlyFolder('C:\\Users\\Ada\\Documents\\Vizor Saves', 'C:\\Users\\Ada')).toBe('Documents › Vizor Saves')
    expect(friendlyFolder('D:\\Saves', 'C:\\Users\\Ada')).toBe('D:\\Saves')
  })
})

describe('matching the person\u2019s games', () => {
  const index = buildSaveIndex(parseLudusaviManifest(MANIFEST))

  it('uses the Steam app id when known', () => {
    expect(matchSaveEntry(index, { name: 'Something else entirely', steamAppId: 1245620 })?.name).toBe('Elden Ring')
  })

  it('else the name, ignoring case, marks and punctuation', () => {
    expect(matchSaveEntry(index, { name: 'ELDEN RING™', steamAppId: null })?.name).toBe('Elden Ring')
    expect(matchSaveEntry(index, { name: 'any-os game', steamAppId: 999 })?.name).toBe('Any OS Game') // unknown id: name
    expect(matchSaveEntry(index, { name: 'Not in the list', steamAppId: null })).toBeNull()
    expect(normaliseGameName('Pokémon: Édition!')).toBe('pokemonedition')
  })
})

describe('the switch and the per-game choice', () => {
  it('a game follows the switch unless it has its own choice', () => {
    let s: SavesSettings = { on: true }
    expect(savesOnFor(s, 'cs2')).toBe(true)
    s = withGameSaveChoice(s, 'cs2', 'off')
    expect(savesOnFor(s, 'cs2')).toBe(false)
    expect(savesOnFor({ ...s, on: false }, 'elden')).toBe(false)
    s = withGameSaveChoice({ ...s, on: false }, 'elden', 'on')
    expect(savesOnFor(s, 'elden')).toBe(true)
    expect(withGameSaveChoice(s, 'cs2', 'follow').games).toEqual({ elden: 'on' })
  })

  it('keeps the newest 5 copies by the time they were made', () => {
    const copies = [6, 1, 3, 7, 2, 5, 4].map((n) => ({ id: `c${n}`, at: new Date(Date.UTC(2026, 11, n)).toISOString() }))
    expect(copiesToDelete(copies).sort()).toEqual(['c1', 'c2'])
    expect(copiesToDelete(copies.slice(0, 3))).toEqual([])
  })
})

describe('backup and restore on a temp folder (safe mode, fixture list)', () => {
  let tmp: string
  let fixture: string
  let dataDir: string
  let clock: number
  let running: boolean
  let reports: string[]
  let settings: SavesSettings
  const game = { id: 'elden-ring', name: 'Elden Ring', exe: 'eldenring.exe', presetId: null } as unknown as GameProfile
  const saveFile = (): string => path.join(fixture, 'winAppData', 'EldenRing', '76561198000000000', 'ER0000.sl2')
  const configFile = (): string => path.join(fixture, 'winAppData', 'EldenRing', 'GraphicsConfig.xml')
  type Rec = { files: { original: string; stored: string; bytes?: number; kind?: string }[] }
  const copyDir = (id: string | undefined): string => path.join(dataDir, 'saves-safe', game.id, id ?? '')
  const record = (id: string | undefined): Rec => JSON.parse(fs.readFileSync(path.join(copyDir(id), SAVE_COPY_FILE), 'utf8')) as Rec

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-saves-'))
    fixture = path.join(tmp, 'fixture')
    dataDir = path.join(tmp, 'data')
    fs.mkdirSync(path.dirname(saveFile()), { recursive: true })
    fs.writeFileSync(path.join(fixture, 'manifest.yaml'), MANIFEST)
    fs.writeFileSync(saveFile(), 'progress 1')
    clock = Date.UTC(2026, 11, 16, 12, 0, 0)
    running = false
    reports = []
    settings = { on: true }
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  const service = (): SavesService =>
    new SavesService({
      dataDir,
      safeMode: true,
      fixtureManifest: path.join(fixture, 'manifest.yaml'),
      fetch: () => {
        throw new Error('safe mode must never download')
      },
      now: () => (clock += 60_000),
      folders: { home: 'C:\\nowhere', osUserName: 'x', appData: 'C:\\nowhere', localAppData: 'C:\\nowhere', documents: 'C:\\nowhere', public: 'C:\\nowhere', programData: 'C:\\nowhere', winDir: 'C:\\nowhere' },
      settings: () => settings,
      games: () => [game],
      steamAppIdFor: () => 1245620,
      installDirsFor: () => Promise.resolve([]),
      storeRoots: () => Promise.resolve([]),
      isRunning: () => running,
      report: (m) => reports.push(m),
      notice: () => undefined
    })

  it('copies the save files after a session into the data folder, with a record of the original paths', async () => {
    const svc = service()
    expect((await svc.loadList()).state).toBe('ready')
    await svc.afterSession(game)
    const g = await svc.gameSaves(game.id)
    expect(g.entry).toBe('Elden Ring')
    expect(g.copies).toHaveLength(1)
    const copyDir = path.join(dataDir, 'saves-safe', game.id, g.copies[0]?.id ?? '')
    const record = JSON.parse(fs.readFileSync(path.join(copyDir, SAVE_COPY_FILE), 'utf8')) as { files: { original: string; stored: string; kind?: string }[] }
    expect(record.files).toHaveLength(1)
    expect(record.files[0]?.original.toLowerCase()).toBe(saveFile().toLowerCase())
    expect(record.files[0]?.kind).toBe('save')
    expect(fs.readFileSync(path.join(copyDir, ...(record.files[0]?.stored ?? '').split('/')), 'utf8')).toBe('progress 1')
    expect(reports).toEqual([])
  })

  it('keeps the settings files in the same copy, each file marked save or settings', async () => {
    fs.writeFileSync(configFile(), 'graphics 1')
    const svc = service()
    await svc.afterSession(game)
    const g = await svc.gameSaves(game.id)
    expect(g.copies[0]).toMatchObject({ files: 2, saves: 1, settings: 1 })
    // the line on the game's page names the save folder only
    expect(g.folders).toHaveLength(1)
    const kinds = Object.fromEntries(record(g.copies[0]?.id).files.map((f) => [path.basename(f.original), f.kind]))
    expect(kinds).toEqual({ 'ER0000.sl2': 'save', 'GraphicsConfig.xml': 'config' })
  })

  describe('restoring only what is ticked', () => {
    const corruptBoth = (): void => {
      fs.writeFileSync(saveFile(), 'corrupt')
      fs.writeFileSync(configFile(), 'reset by update')
    }
    const setup = async (): Promise<{ svc: SavesService; first: string }> => {
      fs.writeFileSync(configFile(), 'graphics 1')
      const svc = service()
      await svc.afterSession(game)
      corruptBoth()
      return { svc, first: (await svc.gameSaves(game.id)).copies[0]?.id ?? '' }
    }
    const safetyFiles = (after: GameSaves): string[] => {
      expect(after.copies[0]?.reason).toBe('before-restore')
      const id = after.copies[0]?.id
      return record(id).files.map((f) => `${path.basename(f.original)}=${fs.readFileSync(path.join(copyDir(id), ...f.stored.split('/')), 'utf8')}`).sort()
    }

    it('saves only: the settings file stays, the safety copy holds exactly the overwritten save', async () => {
      const { svc, first } = await setup()
      // a save file that is not in the copy is not overwritten, so it is not in the safety copy either
      fs.writeFileSync(path.join(path.dirname(saveFile()), 'ER0001.sl2'), 'other slot')
      const after = await svc.restore(game.id, first, ['save'])
      expect(fs.readFileSync(saveFile(), 'utf8')).toBe('progress 1')
      expect(fs.readFileSync(configFile(), 'utf8')).toBe('reset by update')
      expect(safetyFiles(after)).toEqual(['ER0000.sl2=corrupt'])
    })

    it('settings only', async () => {
      const { svc, first } = await setup()
      const after = await svc.restore(game.id, first, ['config'])
      expect(fs.readFileSync(saveFile(), 'utf8')).toBe('corrupt')
      expect(fs.readFileSync(configFile(), 'utf8')).toBe('graphics 1')
      expect(safetyFiles(after)).toEqual(['GraphicsConfig.xml=reset by update'])
      expect(after.copies[0]).toMatchObject({ saves: 0, settings: 1 })
    })

    it('both', async () => {
      const { svc, first } = await setup()
      const after = await svc.restore(game.id, first, ['save', 'config'])
      expect(fs.readFileSync(saveFile(), 'utf8')).toBe('progress 1')
      expect(fs.readFileSync(configFile(), 'utf8')).toBe('graphics 1')
      expect(safetyFiles(after)).toEqual(['ER0000.sl2=corrupt', 'GraphicsConfig.xml=reset by update'])
    })

    it('a copy made before settings were kept (no kinds in its record) counts as saves only', async () => {
      const { svc, first } = await setup()
      const file = path.join(copyDir(first), SAVE_COPY_FILE)
      const old = JSON.parse(fs.readFileSync(file, 'utf8')) as Rec
      // as the earlier version wrote it: saves only, no kind
      old.files = old.files.filter((f) => f.kind === 'save').map((f) => ({ original: f.original, stored: f.stored, bytes: f.bytes }))
      fs.writeFileSync(file, JSON.stringify(old))
      expect((await svc.gameSaves(game.id)).copies[0]).toMatchObject({ files: 1, saves: 1, settings: 0 })
      await expect(svc.restore(game.id, first, ['config'])).rejects.toThrow(/Nothing was restored/)
      expect(fs.readFileSync(configFile(), 'utf8')).toBe('reset by update')
      const after = await svc.restore(game.id, first, ['save', 'config'])
      expect(fs.readFileSync(saveFile(), 'utf8')).toBe('progress 1')
      expect(fs.readFileSync(configFile(), 'utf8')).toBe('reset by update')
      expect(safetyFiles(after)).toEqual(['ER0000.sl2=corrupt'])
      // the safety copy keeps the kind
      expect(record(after.copies[0]?.id).files[0]?.kind).toBe('save')
    })
  })

  it('does nothing when the game is off, and refuses while it still runs', async () => {
    const svc = service()
    settings = withGameSaveChoice({ on: true }, game.id, 'off')
    await svc.afterSession(game)
    expect((await svc.gameSaves(game.id)).copies).toHaveLength(0)
    settings = { on: true }
    running = true
    await expect(svc.afterSession(game)).rejects.toThrow(/still running/)
    expect((await svc.gameSaves(game.id)).copies).toHaveLength(0)
  })

  it('keeps the last 5 copies: the oldest go only after a new one finished', async () => {
    const svc = service()
    for (let i = 1; i <= 7; i++) {
      fs.writeFileSync(saveFile(), `progress ${i}`)
      await svc.afterSession(game)
    }
    const g = await svc.gameSaves(game.id)
    expect(g.copies).toHaveLength(5)
    const newest = path.join(dataDir, 'saves-safe', game.id, g.copies[0]?.id ?? '')
    const rec = JSON.parse(fs.readFileSync(path.join(newest, SAVE_COPY_FILE), 'utf8')) as { files: { stored: string }[] }
    expect(fs.readFileSync(path.join(newest, ...(rec.files[0]?.stored ?? '').split('/')), 'utf8')).toBe('progress 7')
    expect(fs.readdirSync(path.join(dataDir, 'saves-safe', game.id)).some((n) => n.endsWith('.partial'))).toBe(false)
  })

  it('restores a copy after a safety copy of the current saves; refused while the game runs', async () => {
    const svc = service()
    await svc.afterSession(game) // copy of "progress 1"
    fs.writeFileSync(saveFile(), 'corrupt')
    const first = (await svc.gameSaves(game.id)).copies[0]?.id ?? ''

    running = true
    await expect(svc.restore(game.id, first, ['save'])).rejects.toThrow(/Close Elden Ring first/)
    expect(fs.readFileSync(saveFile(), 'utf8')).toBe('corrupt')

    running = false
    const after = await svc.restore(game.id, first, ['save'])
    expect(fs.readFileSync(saveFile(), 'utf8')).toBe('progress 1')
    expect(after.copies).toHaveLength(2)
    const safety = after.copies[0]
    expect(safety?.reason).toBe('before-restore')
    const dir = path.join(dataDir, 'saves-safe', game.id, safety?.id ?? '')
    const rec = JSON.parse(fs.readFileSync(path.join(dir, SAVE_COPY_FILE), 'utf8')) as { files: { stored: string }[] }
    expect(fs.readFileSync(path.join(dir, ...(rec.files[0]?.stored ?? '').split('/')), 'utf8')).toBe('corrupt')
  })

  it('never touches a copy whose record cannot be read', async () => {
    const svc = service()
    for (let i = 1; i <= 5; i++) await svc.afterSession(game)
    const broken = path.join(dataDir, 'saves-safe', game.id, '2000-01-01_00-00-00')
    fs.mkdirSync(broken)
    fs.writeFileSync(path.join(broken, SAVE_COPY_FILE), '{ not json')
    await svc.afterSession(game)
    expect(fs.existsSync(broken)).toBe(true)
    expect(reports.some((r) => r.includes('2000-01-01_00-00-00'))).toBe(true)
  })

  it('safe mode without a fixture list never downloads', async () => {
    const svc = new SavesService({ ...(service() as unknown as { d: ConstructorParameters<typeof SavesService>[0] }).d, fixtureManifest: null })
    await expect(svc.loadList()).rejects.toThrow(/Safe mode/)
  })
})
