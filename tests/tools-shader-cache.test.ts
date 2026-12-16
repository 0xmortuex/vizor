import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertShaderAck, deleteAsHelper, nvCacheDir, runClean, scanCategories, type CleanerEnv, type HelperDeleteDeps, type RunDeps } from '../src/main/tools/cleaner'
import { validateIpcArgs, IpcValidationError } from '../src/main/ipc-validation'
import { helperCommandSchema } from '../src/main/helper/protocol'

let base: string
let env: CleanerEnv
let nv: string
let outside: string

function put(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

beforeAll(() => {
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-shader-')))
  env = {
    tempDir: path.join(base, 'Local', 'Temp'),
    localAppData: path.join(base, 'Local'),
    appData: path.join(base, 'Roaming'),
    programData: path.join(base, 'ProgramData'),
    systemRoot: path.join(base, 'Windows'),
    // SteamA has no shadercache folder: an empty part of the category, not an error
    steam: { libraries: [path.join(base, 'SteamA'), path.join(base, 'SteamB')], problems: [] }
  }
  nv = nvCacheDir(env.programData)
  outside = path.join(base, 'Documents')
  put(path.join(base, 'LocalLow', 'NVIDIA', 'PerDriverVersion', 'DXCache', 'a.nvph'), 'p'.repeat(10))
  put(path.join(base, 'SteamB', 'steamapps', 'shadercache', '730', 'fozpipelinesv6', 'x.foz'), 's'.repeat(20))
  put(path.join(base, 'SteamB', 'steamapps', 'common', 'Game', 'game.exe'), 'not a cache')
  put(path.join(nv, 'n1.bin'), 'n'.repeat(30))
  put(path.join(nv, 'n2.toc'), 'n'.repeat(40))
  put(path.join(nv, 'sub', 'deep.bin'), 'd')
  put(path.join(outside, 'precious.txt'), 'keep me')
  fs.symlinkSync(outside, path.join(nv, 'jn'), 'junction')
})

afterAll(() => {
  fs.rmdirSync(path.join(nv, 'jn'))
  fs.rmSync(base, { recursive: true, force: true })
})

const scan = () => scanCategories({ env, now: Date.now(), excluded: [] })
const names = (files: { path: string }[] | undefined): string[] => (files ?? []).map((f) => path.basename(f.path)).sort()

const realHelperIo: HelperDeleteDeps = {
  lstat: async (p) => {
    const s = fs.lstatSync(p)
    return { size: s.size, isFile: s.isFile(), isLink: s.isSymbolicLink() }
  },
  unlink: async (p) => fs.rmSync(p),
  realpath: fs.realpathSync.native
}

function deps(over: Partial<RunDeps> = {}): RunDeps {
  return {
    mode: 'delete',
    trash: async () => {
      throw new Error('the Recycle Bin is not used in these tests')
    },
    unlink: async (p) => fs.rmSync(p),
    lstat: realHelperIo.lstat,
    realpath: fs.realpathSync.native,
    ...over
  }
}

describe('shader cache locations', () => {
  it('adds NVIDIA PerDriverVersion\\DXCache under LocalLow and every Steam library\'s steamapps\\shadercache', async () => {
    const s = await scan()
    expect(names(s.files.get('shader-nvidia'))).toEqual(['a.nvph'])
    expect(names(s.files.get('shader-steam'))).toEqual(['x.foz'])
    expect(s.categories.find((c) => c.id === 'shader-steam')?.problem).toBeNull()
  })

  it('lists NV_Cache as a helper category, files directly inside only, never selected by default', async () => {
    const s = await scan()
    const c = s.categories.find((x) => x.id === 'shader-nvidia-system')
    expect(c).toMatchObject({ access: 'helper', selectedByDefault: false, recommendedMode: 'delete', fileCount: 2, bytes: 70 })
    expect(names(s.files.get('shader-nvidia-system'))).toEqual(['n1.bin', 'n2.toc'])
  })

  it('shows why the Steam library list may be incomplete', async () => {
    const s = await scanCategories({ env: { ...env, steam: { libraries: [], problems: ['libraryfolders.vdf could not be read'] } }, now: Date.now(), excluded: [] })
    expect(s.categories.find((c) => c.id === 'shader-steam')).toMatchObject({ fileCount: 0, problem: 'libraryfolders.vdf could not be read' })
  })
})

describe('a Steam library that points elsewhere', () => {
  it('a steamapps\\shadercache that is a junction to another folder is left out, with the reason', async () => {
    const lib = path.join(base, 'SteamEvil')
    fs.mkdirSync(path.join(lib, 'steamapps'), { recursive: true })
    fs.symlinkSync(outside, path.join(lib, 'steamapps', 'shadercache'), 'junction')
    const s = await scanCategories({ env: { ...env, steam: { libraries: [lib], problems: [] } }, now: Date.now(), excluded: [] })
    expect(s.files.get('shader-steam') ?? []).toEqual([])
    expect(s.categories.find((c) => c.id === 'shader-steam')?.problem).toMatch(/points to .* so it was left out/)
  })
})

describe('the admin helper\'s NV_Cache delete', () => {
  it('re-checks every path against its own folder: only plain files directly inside are deleted', async () => {
    put(path.join(nv, 'gone-soon.bin'), 'g')
    fs.rmSync(path.join(nv, 'gone-soon.bin'))
    const paths = [
      path.join(outside, 'precious.txt'),
      path.join(nv, 'sub', 'deep.bin'),
      path.join(nv, 'jn', 'precious.txt'),
      `${nv}\\..\\..\\Documents\\precious.txt`,
      path.join(nv, 'gone-soon.bin'),
      path.join(nv, 'sub')
    ]
    const rows = await deleteAsHelper(nv, paths, realHelperIo)
    expect(rows.map((r) => r.path)).toEqual(paths)
    expect(rows.every((r) => !r.removed && r.reason !== null)).toBe(true)
    expect(rows[4]?.reason).toBe('it was already gone')
    expect(fs.existsSync(path.join(outside, 'precious.txt'))).toBe(true)
    expect(fs.existsSync(path.join(nv, 'sub', 'deep.bin'))).toBe(true)
  })

  it('refuses a file whose real path is elsewhere (swapped for a link after the scan)', async () => {
    const target = path.join(nv, 'n1.bin')
    const rows = await deleteAsHelper(nv, [target], { ...realHelperIo, realpath: (p) => (p === target ? path.join(outside, 'precious.txt') : fs.realpathSync.native(p)) })
    expect(rows[0]).toMatchObject({ removed: false })
    expect(rows[0]?.reason).toMatch(/really lives at/)
    expect(fs.existsSync(target)).toBe(true)
  })

  it('refuses everything when the NV_Cache folder itself was replaced by a junction (the admin delete would follow it)', async () => {
    const redirected = path.join(path.dirname(nv), 'nv-redirected')
    fs.symlinkSync(outside, redirected, 'junction')
    try {
      await expect(deleteAsHelper(redirected, [path.join(redirected, 'precious.txt')], realHelperIo)).rejects.toThrow(/points somewhere else/)
      expect(fs.existsSync(path.join(outside, 'precious.txt'))).toBe(true)
    } finally {
      fs.rmdirSync(redirected)
    }
  })

  it('the wire command takes at most one chunk of bounded paths and nothing else', () => {
    expect(helperCommandSchema.safeParse({ type: 'cleaner.nvCacheDelete', paths: ['C:\\ProgramData\\NVIDIA Corporation\\NV_Cache\\a.bin'] }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'cleaner.nvCacheDelete', paths: [] }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'cleaner.nvCacheDelete', paths: Array.from({ length: 51 }, (_, i) => `C:\\x\\${i}`) }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'cleaner.nvCacheDelete', paths: ['C:\\a'], root: 'C:\\Windows' }).success).toBe(false)
  })
})

describe('cleaning NV_Cache through the helper', () => {
  it('refuses without the helper, and refuses the Recycle Bin, before touching anything', async () => {
    const s = await scan()
    await expect(runClean(s, ['shader-nvidia-system', 'shader-nvidia'], deps())).rejects.toThrow(/admin helper/)
    await expect(runClean(s, ['shader-nvidia-system'], deps({ mode: 'recycle', helperDelete: async () => [] }))).rejects.toThrow(/Recycle Bin/)
    expect(fs.existsSync(path.join(nv, 'n1.bin'))).toBe(true)
    expect(fs.existsSync(path.join(base, 'LocalLow', 'NVIDIA', 'PerDriverVersion', 'DXCache', 'a.nvph'))).toBe(true)
  })

  it('sends only the NV_Cache files to the helper and counts what it removed', async () => {
    const s = await scan()
    const sent: string[][] = []
    const r = await runClean(s, ['shader-nvidia', 'shader-nvidia-system'], deps({
      helperDelete: async (paths) => {
        sent.push(paths)
        return deleteAsHelper(nv, paths, realHelperIo)
      }
    }))
    expect(sent).toHaveLength(1)
    expect([...(sent[0] ?? [])].sort()).toEqual([path.join(nv, 'n1.bin'), path.join(nv, 'n2.toc')])
    expect(r).toMatchObject({ removedCount: 3, removedBytes: 80, permanentCount: 3, skippedCount: 0, cancelled: false })
    expect(fs.existsSync(path.join(nv, 'n1.bin'))).toBe(false)
    expect(fs.existsSync(path.join(nv, 'sub', 'deep.bin'))).toBe(true)
  })

  it('raises when the helper answers for other files than it was sent', async () => {
    put(path.join(nv, 'n3.bin'), 'x')
    const s = await scan()
    await expect(runClean(s, ['shader-nvidia-system'], deps({ helperDelete: async () => [{ path: 'C:\\Windows\\x', removed: true, bytes: 1, reason: null }] }))).rejects.toThrow(/other files/)
  })
})

describe('the shader acknowledgement', () => {
  it('is required for every run with a shader cache, and only then', () => {
    expect(() => assertShaderAck(['user-temp-old', 'shader-steam'], false)).toThrow(/stutter/)
    expect(() => assertShaderAck(['shader-nvidia-system'], false)).toThrow(/stutter/)
    expect(() => assertShaderAck(['shader-d3d'], true)).not.toThrow()
    expect(() => assertShaderAck(['user-temp-old'], false)).not.toThrow()
  })

  it('is checked on the IPC boundary too', () => {
    expect(validateIpcArgs('tools:cleanRun', ['scan-1', ['shader-amd'], 1, 1, 'delete', true])).toEqual(['scan-1', ['shader-amd'], 1, 1, 'delete', true])
    expect(() => validateIpcArgs('tools:cleanRun', ['scan-1', ['shader-amd'], 1, 1, 'delete', false])).toThrow(IpcValidationError)
    expect(() => validateIpcArgs('tools:cleanRun', ['scan-1', ['shader-amd'], 1, 1, 'delete'])).toThrow(IpcValidationError)
    expect(() => validateIpcArgs('tools:cleanRun', ['scan-1', ['shader-amd'], 1, 1, 'delete', 'yes'])).toThrow(IpcValidationError)
  })
})
