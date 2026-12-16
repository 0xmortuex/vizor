/**
 * saves: the safety rules of backup and restore, on a temp folder through the service in safe mode (a fixture
 * list and fixture save folders). The limits are lowered here (the walk caps, the file size limit) so a test
 * can reach them; tests/saves.test.ts runs with the real ones.
 *  - a restore writes only into the game's save and settings folders, else nothing at all
 *  - no copy is made (and none deleted) when no file could be copied
 *  - a search that reads too much is stopped
 *  - links and junctions are never followed or copied, except a save folder that is itself one
 *  - a file that changes while it is copied fails the copy (after one retry)
 *  - the wizard step downloads nothing before "Yes"
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { insideSavePattern, SAVE_COPY_FILE, type SavesSettings } from '../src/shared/saves'
import { SavesService } from '../src/main/saves/service'
import type { GameProfile } from '../src/shared/schemas'

vi.mock('../src/shared/saves', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/shared/saves')>()),
  MAX_WALK_ENTRIES: 200,
  MAX_WALK_DEPTH: 6,
  MAX_SAVE_FILE_BYTES: 1000
}))

const MANIFEST = `---
"Elden Ring":
  files:
    "<winAppData>/EldenRing/<storeUserId>":
      tags:
        - save
    "<winAppData>/Deep/**/*.sav":
      tags:
        - save
    "<winAppData>/Linked/*.sav":
      tags:
        - save
  steam:
    id: 1245620
`

describe('a file inside an expanded save path', () => {
  it('matches the path itself or anything inside what it matches, ** as any number of folders', () => {
    expect(insideSavePattern('C:\\A\\EldenRing\\123\\ER0000.sl2', 'C:/A/EldenRing/*')).toBe(true)
    expect(insideSavePattern('c:\\a\\eldenring\\GraphicsConfig.xml', 'C:/A/EldenRing/GraphicsConfig.xml')).toBe(true)
    expect(insideSavePattern('C:\\A\\Deep\\x\\y\\s.sav', 'C:/A/Deep/**/*.sav')).toBe(true)
    expect(insideSavePattern('C:\\A\\Deep\\s.sav', 'C:/A/Deep/**/*.sav')).toBe(true)
    expect(insideSavePattern('C:\\A\\Deep\\s.txt', 'C:/A/Deep/**/*.sav')).toBe(false)
    expect(insideSavePattern('C:\\A\\EldenRing', 'C:/A/EldenRing/*')).toBe(false)
    expect(insideSavePattern('C:\\Windows\\evil.dll', 'C:/A/EldenRing/*')).toBe(false)
    expect(insideSavePattern('D:\\A\\EldenRing\\1\\x', 'C:/A/EldenRing/*')).toBe(false)
  })
})

describe('backup and restore safety (safe mode, fixture list)', () => {
  let tmp: string
  let fixture: string
  let dataDir: string
  let outside: string
  let clock: number
  let notices: string[]
  const settings: SavesSettings = { on: true }
  const game = { id: 'elden-ring', name: 'Elden Ring', exe: 'eldenring.exe', presetId: null } as unknown as GameProfile
  const appData = (...p: string[]): string => path.join(fixture, 'winAppData', ...p)
  const saveDir = (): string => appData('EldenRing', '76561198000000000')
  const saveFile = (): string => path.join(saveDir(), 'ER0000.sl2')
  const gameDir = (): string => path.join(dataDir, 'saves-safe', game.id)
  type Rec = { files: { original: string; stored: string; bytes: number; kind?: string }[] }
  const recordFile = (id: string): string => path.join(gameDir(), id, SAVE_COPY_FILE)
  const record = (id: string): Rec => JSON.parse(fs.readFileSync(recordFile(id), 'utf8')) as Rec
  const storedText = (id: string, stored: string): string => fs.readFileSync(path.join(gameDir(), id, ...stored.split('/')), 'utf8')
  const junction = (target: string, link: string): void => {
    fs.mkdirSync(target, { recursive: true })
    fs.symlinkSync(target, link, 'junction')
  }

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-saves-safety-'))
    fixture = path.join(tmp, 'fixture')
    dataDir = path.join(tmp, 'data')
    // inside the fixture folder, so the safe-mode guard lets it through to the rule under test
    outside = path.join(fixture, 'outside')
    fs.mkdirSync(saveDir(), { recursive: true })
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(fixture, 'manifest.yaml'), MANIFEST)
    fs.writeFileSync(saveFile(), 'progress 1')
    clock = Date.UTC(2026, 11, 16, 12, 0, 0)
    notices = []
  })
  afterEach(() => {
    vi.restoreAllMocks()
    // links are removed, never followed (Node's rm)
    fs.rmSync(tmp, { recursive: true, force: true })
  })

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
      isRunning: () => false,
      report: () => undefined,
      notice: (title, body) => notices.push(`${title}: ${body}`)
    })

  const copies = (): string[] => (fs.existsSync(gameDir()) ? fs.readdirSync(gameDir()).sort() : [])

  describe('1. a restore writes only into the game\u2019s save and settings folders', () => {
    /** A copy whose record also sends its file to `evil` (as a damaged or edited record could). */
    const tampered = async (evil: string): Promise<{ svc: SavesService; id: string }> => {
      const svc = service()
      await svc.afterSession(game)
      const id = copies()[0] as string
      const rec = record(id)
      const first = rec.files[0] as Rec['files'][number]
      rec.files.push({ ...first, original: evil })
      fs.writeFileSync(recordFile(id), JSON.stringify(rec))
      fs.writeFileSync(saveFile(), 'corrupt')
      return { svc, id }
    }
    const refusedAsAWhole = async (evil: string): Promise<void> => {
      const { svc, id } = await tampered(evil)
      await expect(svc.restore(game.id, id, ['save'])).rejects.toThrow(/Nothing was restored: .* is not in a save or settings folder of Elden Ring/)
      // nothing written: not the good file either, no safety copy
      expect(fs.readFileSync(saveFile(), 'utf8')).toBe('corrupt')
      expect(fs.existsSync(path.join(outside, 'evil.sl2'))).toBe(false)
      expect(copies()).toEqual([id])
    }

    it('refuses a file outside every save folder', async () => {
      await refusedAsAWhole(path.join(outside, 'evil.sl2'))
    })

    it('refuses a path that climbs with ".."', async () => {
      await refusedAsAWhole(`${saveDir()}\\..\\..\\..\\outside\\evil.sl2`)
    })

    it('refuses a path through a junction inside the save folder that leads elsewhere', async () => {
      junction(outside, path.join(saveDir(), 'junc'))
      await refusedAsAWhole(path.join(saveDir(), 'junc', 'evil.sl2'))
    })

    it('refuses an alternate data stream', async () => {
      await refusedAsAWhole(`${saveFile()}:hidden`)
    })

    it('refuses a name Windows would trim (trailing dot)', async () => {
      await refusedAsAWhole(`${saveDir()}\\sub.\\evil.sl2`)
    })

    it('still restores a good copy', async () => {
      const svc = service()
      await svc.afterSession(game)
      fs.writeFileSync(saveFile(), 'corrupt')
      await svc.restore(game.id, copies()[0] as string, ['save'])
      expect(fs.readFileSync(saveFile(), 'utf8')).toBe('progress 1')
    })
  })

  it('2. no copy is made, and none deleted, when every file is over the size limit', async () => {
    const svc = service()
    for (let i = 1; i <= 5; i++) {
      fs.writeFileSync(saveFile(), `progress ${i}`)
      await svc.afterSession(game)
    }
    const before = copies()
    expect(before).toHaveLength(5)
    fs.writeFileSync(saveFile(), 'x'.repeat(2000))
    for (let i = 0; i < 3; i++) await expect(svc.afterSession(game)).rejects.toThrow(/no save file could be copied .* earlier copies were kept/)
    expect(copies()).toEqual(before)
    expect(notices.some((n) => n.includes('ER0000.sl2'))).toBe(true)
  })

  describe('3. a search that reads too much is stopped', () => {
    it('too deep under **', async () => {
      const deep = appData('Deep', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')
      fs.mkdirSync(deep, { recursive: true })
      fs.writeFileSync(path.join(deep, 'x.sav'), 'x')
      await expect(service().afterSession(game)).rejects.toThrow(/too much to search/)
      expect(copies()).toEqual([])
    })

    it('too many entries', async () => {
      for (let i = 0; i < 250; i++) fs.mkdirSync(appData('Deep', `d${i}`), { recursive: true })
      await expect(service().afterSession(game)).rejects.toThrow(/too much to search \(more than 200 entries/)
      expect(copies()).toEqual([])
    })
  })

  describe('4. links and junctions are never followed or copied', () => {
    it('a junction inside a save folder or beside it', async () => {
      fs.writeFileSync(path.join(outside, 'stolen.sl2'), 'not a save')
      fs.writeFileSync(path.join(outside, 'stolen.sav'), 'not a save')
      junction(outside, path.join(saveDir(), 'junc'))
      junction(outside, appData('EldenRing', 'junc2'))
      // Node on Windows reports a junction as a link when a folder is read
      expect(fs.readdirSync(appData('EldenRing'), { withFileTypes: true }).find((e) => e.name === 'junc2')?.isSymbolicLink()).toBe(true)
      await service().afterSession(game)
      const id = copies()[0] as string
      expect(record(id).files.map((f) => path.basename(f.original))).toEqual(['ER0000.sl2'])
    })

    it('a save folder that is itself a junction (moved to another drive) is backed up and restored, links inside it are not', async () => {
      const moved = path.join(outside, 'moved')
      fs.mkdirSync(moved)
      fs.writeFileSync(path.join(moved, 'slot1.sav'), 'moved save')
      junction(outside, path.join(moved, 'inner'))
      fs.writeFileSync(path.join(outside, 'stolen.sav'), 'not a save')
      junction(moved, appData('Linked'))
      expect(fs.lstatSync(appData('Linked')).isSymbolicLink()).toBe(true)
      const svc = service()
      await svc.afterSession(game)
      const id = copies()[0] as string
      expect(record(id).files.map((f) => path.basename(f.original)).sort()).toEqual(['ER0000.sl2', 'slot1.sav'])
      fs.writeFileSync(path.join(moved, 'slot1.sav'), 'corrupt')
      await svc.restore(game.id, id, ['save'])
      expect(fs.readFileSync(path.join(moved, 'slot1.sav'), 'utf8')).toBe('moved save')
    })

    it('a save folder that is a junction into the copies folder is not read', async () => {
      fs.mkdirSync(gameDir(), { recursive: true })
      junction(gameDir(), appData('Linked'))
      await service().afterSession(game)
      const id = copies()[0] as string
      expect(record(id).files.map((f) => path.basename(f.original))).toEqual(['ER0000.sl2'])
    })

    it('a file that is a link', async (ctx) => {
      fs.writeFileSync(path.join(outside, 'target.sl2'), 'not a save')
      try {
        fs.symlinkSync(path.join(outside, 'target.sl2'), path.join(saveDir(), 'link.sl2'), 'file')
      } catch (err) {
        // file links need Developer Mode or admin on Windows
        if ((err as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip()
        throw err
      }
      await service().afterSession(game)
      expect(record(copies()[0] as string).files.map((f) => path.basename(f.original))).toEqual(['ER0000.sl2'])
    })
  })

  describe('5. a file that changes while it is copied', () => {
    const changeDuringCopy = (times: number): void => {
      const real = fs.promises.copyFile.bind(fs.promises)
      let n = 0
      vi.spyOn(fs.promises, 'copyFile').mockImplementation(async (from, to, mode) => {
        await real(from, to, mode)
        if (n++ < times) fs.appendFileSync(from as string, ' more')
      })
    }

    it('is copied again once; the copy holds what the file holds after', async () => {
      changeDuringCopy(1)
      await service().afterSession(game)
      const id = copies()[0] as string
      const f = record(id).files[0] as Rec['files'][number]
      expect(storedText(id, f.stored)).toBe('progress 1 more')
      expect(f.bytes).toBe('progress 1 more'.length)
    })

    it('fails the copy when it changes again: nothing is finished, earlier copies stay', async () => {
      const svc = service()
      await svc.afterSession(game)
      const before = copies()
      changeDuringCopy(2)
      await expect(svc.afterSession(game)).rejects.toThrow(/changed while it was being copied/)
      expect(copies()).toEqual(before)
    })
  })
})

describe('6. the wizard step', () => {
  const ui = fs.readFileSync(new URL('../src/renderer/src/pages/saves/SavesUi.tsx', import.meta.url), 'utf8')
  const start = ui.indexOf('export function SavesWizardStep(')
  const step = ui.slice(start, ui.indexOf('\nexport function ', start + 10))

  it('downloads the save list only after "Yes", and lists no games before it', () => {
    expect(start).toBeGreaterThan(-1)
    expect(step).not.toContain('useEffect')
    expect(step).not.toContain('saves:found')
    expect(step.match(/saves:loadList/g)).toHaveLength(1)
    expect(step).toMatch(/if \(on\) void run\([^\n]*invoke\('saves:loadList'\)/)
  })
})
