/** startfail: the PE import parser, the DLL -> Microsoft package map, the quick-exit rule, the popup match, the missing-DLL search. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isResolvedByWindows, popupDlls, readPeImports, runtimeFor, runtimesOf, runtimeUrl, startFailTrigger, unknownDlls, type Bits, type ReadAt } from '../src/shared/startfail'
import { findStartFail, missingDlls, parsePopupEvents, parseStartFailFixture, startFailFinder, type DllLookup } from '../src/main/sessions/startfail-reader'
import { emptyApplied, type SessionRecord } from '../src/shared/sessions'

/** A tiny PE with one section holding the import table (and the delay-load table when `delayed` is given). */
function buildPe(bits: Bits, dlls: readonly string[], machine = bits === 64 ? 0x8664 : 0x14c, delayed: readonly string[] = []): Uint8Array {
  const optSize = bits === 64 ? 240 : 224
  const secTable = 0x40 + 24 + optSize
  const raw = 0x200
  const va = 0x1000
  const descBytes = (dlls.length + 1) * 20
  const delayBytes = delayed.length > 0 ? (delayed.length + 1) * 32 : 0
  const all = [...dlls, ...delayed]
  const names = all.map((d) => Buffer.from(`${d}\0`, 'latin1'))
  const secSize = descBytes + delayBytes + names.reduce((n, b) => n + b.length, 0)
  const buf = Buffer.alloc(raw + secSize)
  buf.write('MZ', 0, 'latin1')
  buf.writeUInt32LE(0x40, 0x3c)
  buf.write('PE\0\0', 0x40, 'latin1')
  buf.writeUInt16LE(machine, 0x44)
  buf.writeUInt16LE(1, 0x46) // sections
  buf.writeUInt16LE(optSize, 0x54)
  const opt = 0x40 + 24
  buf.writeUInt16LE(bits === 64 ? 0x20b : 0x10b, opt)
  const countAt = opt + (bits === 64 ? 108 : 92)
  buf.writeUInt32LE(16, countAt)
  buf.writeUInt32LE(va, countAt + 4 + 8) // import directory RVA
  buf.writeUInt32LE(descBytes, countAt + 4 + 12)
  if (delayed.length > 0) buf.writeUInt32LE(va + descBytes, countAt + 4 + 13 * 8) // delay import directory RVA
  buf.write('.idata', secTable, 'latin1')
  buf.writeUInt32LE(secSize, secTable + 8)
  buf.writeUInt32LE(va, secTable + 12)
  buf.writeUInt32LE(secSize, secTable + 16)
  buf.writeUInt32LE(raw, secTable + 20)
  let nameAt = descBytes + delayBytes
  all.forEach((_, i) => {
    if (i < dlls.length) buf.writeUInt32LE(va + nameAt, raw + i * 20 + 12)
    else {
      const at = raw + descBytes + (i - dlls.length) * 32
      buf.writeUInt32LE(1, at) // attributes: RVA-based
      buf.writeUInt32LE(va + nameAt, at + 4)
    }
    ;(names[i] as Buffer).copy(buf, raw + nameAt)
    nameAt += (names[i] as Buffer).length
  })
  return buf
}

const reader =
  (b: Uint8Array): ReadAt =>
  (offset, length) =>
    b.subarray(offset, offset + length)

describe('the PE import parser', () => {
  it('reads the imported DLLs and the bitness of a 32- and a 64-bit program', () => {
    expect(readPeImports(reader(buildPe(32, ['KERNEL32.dll', 'VCRUNTIME140.dll'])))).toEqual({ bits: 32, dlls: ['KERNEL32.dll', 'VCRUNTIME140.dll'], delayed: [] })
    expect(readPeImports(reader(buildPe(64, ['d3dx9_43.dll'])))).toEqual({ bits: 64, dlls: ['d3dx9_43.dll'], delayed: [] })
    expect(readPeImports(reader(buildPe(64, [])))).toEqual({ bits: 64, dlls: [], delayed: [] })
    expect(readPeImports(reader(buildPe(64, ['KERNEL32.dll'], 0x8664, ['XINPUT1_3.dll', 'nvapi64.dll'])))).toEqual({ bits: 64, dlls: ['KERNEL32.dll'], delayed: ['XINPUT1_3.dll', 'nvapi64.dll'] })
  })

  it('raises on what is not an x86/x64 Windows program', () => {
    expect(() => readPeImports(reader(Buffer.from('hello')))).toThrow(/cut short/)
    expect(() => readPeImports(reader(Buffer.alloc(256)))).toThrow(/no MZ header/)
    expect(() => readPeImports(reader(buildPe(64, ['a.dll'], 0xaa64)))).toThrow(/only x86 and x64/)
    // a name that is a path, not a file name
    expect(() => readPeImports(reader(buildPe(64, ['..\\..\\evil.dll'])))).toThrow(/not a file name/)
    // the import table pointed past the bytes the file holds (memory-only part of the section)
    const pe = Buffer.from(buildPe(64, ['a.dll']))
    pe.writeUInt32LE(0x10000, 0x40 + 24 + 240 + 8) // VirtualSize far larger than the raw data
    pe.writeUInt32LE(0x1000 + 0x8000, 0x40 + 24 + 108 + 4 + 8)
    expect(() => readPeImports(reader(pe))).toThrow(/not in the file/)
  })

  it.runIf(process.platform === 'win32')('reads a real Windows program (read only)', () => {
    const file = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'notepad.exe')
    const fd = fs.openSync(file, 'r')
    try {
      const got = readPeImports((offset, length) => {
        const b = Buffer.alloc(length)
        return b.subarray(0, fs.readSync(fd, b, 0, length, offset))
      })
      expect(got.bits).toBe(64)
      expect(got.dlls.map((d) => d.toLowerCase())).toContain('user32.dll')
    } finally {
      fs.closeSync(fd)
    }
  })
})

describe('which Microsoft package installs a DLL', () => {
  it('maps the Visual C++ and DirectX files, any case', () => {
    expect(['vcruntime140.dll', 'VCRUNTIME140_1.dll', 'msvcp140.dll', 'msvcp140_2.dll', 'concrt140.dll'].map(runtimeFor)).toEqual(Array(5).fill('vc2015'))
    expect([runtimeFor('msvcr120.dll'), runtimeFor('msvcp110.dll'), runtimeFor('MSVCR100.dll')]).toEqual(['vc2013', 'vc2012', 'vc2010'])
    expect(['d3dx9_43.dll', 'd3dx10_43.dll', 'd3dx11_43.dll', 'xinput1_3.dll', 'xaudio2_7.dll', 'x3daudio1_7.dll', 'd3dcompiler_43.dll'].map(runtimeFor)).toEqual(Array(7).fill('directx'))
  })

  it('knows nothing of other files (no loose DLLs are ever offered)', () => {
    expect(runtimeFor('steam_api64.dll')).toBeNull()
    expect(runtimeFor('d3dcompiler_47.dll')).toBeNull() // part of Windows
    expect(runtimeFor('xinput1_4.dll')).toBeNull() // part of Windows
  })

  it('API sets and the WinSxS runtimes are never looked for as files', () => {
    expect(isResolvedByWindows('api-ms-win-crt-runtime-l1-1-0.dll')).toBe(true)
    expect(isResolvedByWindows('MSVCR90.dll')).toBe(true)
    expect(isResolvedByWindows('vcruntime140.dll')).toBe(false)
  })

  it('opens only Microsoft download pages, for the bitness of the game', () => {
    expect(runtimeUrl('vc2015', 32)).toBe('https://aka.ms/vs/17/release/vc_redist.x86.exe')
    expect(runtimeUrl('vc2015', 64)).toBe('https://aka.ms/vs/17/release/vc_redist.x64.exe')
    for (const r of ['vc2013', 'vc2012', 'vc2010', 'directx'] as const) expect(new URL(runtimeUrl(r, 32)).hostname).toMatch(/(^|\.)microsoft\.com$/)
  })

  it('lists each package once and the unknown files apart', () => {
    const info = { at: '2026-12-16T20:00:00.000Z', bits: 32 as const, missing: [{ dll: 'vcruntime140.dll', runtime: 'vc2015' as const }, { dll: 'msvcp140.dll', runtime: 'vc2015' as const }, { dll: 'foo.dll', runtime: null }] }
    expect(runtimesOf(info)).toEqual(['vc2015'])
    expect(unknownDlls(info)).toEqual(['foo.dll'])
  })
})

const START = '2026-12-16T20:00:00.000Z'
function session(durationMs: number, over: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: 's1',
    gameId: 'g',
    gameName: 'Game',
    exe: 'game.exe',
    startedAt: START,
    endedAt: new Date(Date.parse(START) + durationMs).toISOString(),
    durationMs,
    applied: emptyApplied(),
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: null,
    ...over
  }
}

describe('the quick-exit rule', () => {
  it('under 20 s is checked; up to 5 min only with the popup; longer, app quits and recoveries never', () => {
    expect(startFailTrigger(session(19_999))).toBe('quick')
    expect(startFailTrigger(session(20_000))).toBe('popup')
    expect(startFailTrigger(session(5 * 60_000))).toBeNull()
    expect(startFailTrigger(session(1000, { endReason: 'app-quit' }))).toBeNull()
    expect(startFailTrigger(session(1000, { endReason: 'recovered' }))).toBeNull()
    expect(startFailTrigger(session(0, { clockWarning: true }))).toBeNull()
  })
})

describe("Windows' missing-DLL popup", () => {
  const ev = (caption: string, message: string, at = START) => ({ at, props: [caption, message] })
  const T0 = Date.parse(START) - 10_000
  const T1 = Date.parse(START) + 60_000
  it('takes the DLL names of the game’s popup, in any language', () => {
    expect(popupDlls([ev('Game.exe - System Error', 'The code execution cannot proceed because VCRUNTIME140.dll was not found.')], 'game.exe', T0, T1)).toEqual(['vcruntime140.dll'])
    expect(popupDlls([ev('game.exe - Sistem Hatası', 'MSVCP140.dll bulunamadığından kod yürütme işlemine devam edilemiyor.')], 'game.exe', T0, T1)).toEqual(['msvcp140.dll'])
  })
  it('ignores another program whose name starts the same, and popups outside the session', () => {
    expect(popupDlls([ev('game.exe.backup - System Error', 'x.dll was not found')], 'game.exe', T0, T1)).toBeNull()
    expect(popupDlls([ev('game.exe - System Error', 'x.dll was not found', '2026-01-01T00:00:00.000Z')], 'game.exe', T0, T1)).toBeNull()
  })
  it('ignores other programs and popups that name no DLL', () => {
    expect(popupDlls([ev('other.exe - System Error', 'x.dll was not found')], 'game.exe', T0, T1)).toBeNull()
    expect(popupDlls([ev('game.exe - Application Error', 'The application was unable to start correctly (0xc000007b).')], 'game.exe', T0, T1)).toBeNull()
  })
  it('parses the reader output and raises on anything else', () => {
    expect(parsePopupEvents('')).toEqual([])
    expect(parsePopupEvents('[{"at":"x","props":["a",1]}]')).toEqual([{ at: 'x', props: ['a', '1'] }])
    expect(() => parsePopupEvents('{"at":1}')).toThrow(/unexpected/)
  })
})

describe('the missing-DLL search', () => {
  const lookup = (files: Record<string, readonly string[]>, present: readonly string[], bits: Bits = 32): DllLookup => ({
    imports: (f) => {
      const dlls = files[f.toLowerCase()]
      if (!dlls) throw new Error(`no such program ${f}`)
      return { bits, dlls: [...dlls], delayed: [] }
    },
    exists: (f) => present.includes(f.toLowerCase()) || f.toLowerCase() in files,
    windowsDir: 'c:\\windows',
    pathDirs: []
  })

  it('looks in the game folder and SysWOW64 for a 32-bit game, and one level into the game’s own DLLs', () => {
    const l = lookup({ 'c:\\g\\game.exe': ['KERNEL32.dll', 'UnityPlayer.dll', 'api-ms-win-crt-heap-l1-1-0.dll'], 'c:\\g\\unityplayer.dll': ['VCRUNTIME140.dll', 'd3dx9_43.dll', 'kernel32.dll'] }, ['c:\\windows\\syswow64\\kernel32.dll', 'c:\\windows\\system32\\vcruntime140.dll'])
    expect(missingDlls(l, 'C:\\g\\game.exe', [])).toEqual({ bits: 32, missing: ['vcruntime140.dll', 'd3dx9_43.dll'] })
  })

  it('a 64-bit game looks in System32; popup names are added', () => {
    const l = lookup({ 'c:\\g\\game.exe': ['vcruntime140.dll'] }, ['c:\\windows\\system32\\vcruntime140.dll'], 64)
    expect(missingDlls(l, 'C:\\g\\game.exe', ['msvcp140.dll'])).toEqual({ bits: 64, missing: ['msvcp140.dll'] })
  })

  const deps = (popup: string, l: DllLookup) => ({ run: () => Promise.resolve(popup), lookup: () => l, now: () => Date.parse('2026-12-16T20:01:00.000Z'), log: () => undefined })
  const broken = lookup({ 'c:\\g\\game.exe': ['vcruntime140.dll', 'foo.dll'] }, [])

  it('a quick exit missing DLLs is a start failure; nothing missing is nothing', async () => {
    expect(await findStartFail(deps('[]', broken), session(3000), 'C:\\g\\game.exe')).toEqual({
      at: '2026-12-16T20:01:00.000Z',
      bits: 32,
      missing: [
        { dll: 'vcruntime140.dll', runtime: 'vc2015' },
        { dll: 'foo.dll', runtime: null }
      ]
    })
    expect(await findStartFail(deps('[]', lookup({ 'c:\\g\\game.exe': ['kernel32.dll'] }, ['c:\\windows\\syswow64\\kernel32.dll'])), session(3000), 'C:\\g\\game.exe')).toBeNull()
  })

  it('a longer session is checked only when the popup named the game', async () => {
    expect(await findStartFail(deps('[]', broken), session(60_000), 'C:\\g\\game.exe')).toBeNull()
    const popup = JSON.stringify([{ at: START, props: ['game.exe - System Error', 'VCRUNTIME140.dll was not found'] }])
    expect((await findStartFail(deps(popup, broken), session(60_000), 'C:\\g\\game.exe'))?.missing[0]).toEqual({ dll: 'vcruntime140.dll', runtime: 'vc2015' })
    expect(await findStartFail(deps(popup, broken), session(10 * 60_000), 'C:\\g\\game.exe')).toBeNull()
  })

  it('an unknown program path is logged, not guessed', async () => {
    const lines: string[] = []
    expect(await findStartFail({ ...deps('[]', broken), log: (l) => lines.push(l) }, session(3000), null)).toBeNull()
    expect(lines).toHaveLength(1)
  })

  it('a program that cannot be read raises', async () => {
    await expect(findStartFail(deps('[]', broken), session(3000), 'C:\\other\\x.exe')).rejects.toThrow(/no such program/)
  })
})

describe('safe mode', () => {
  it('reads nothing; the fixture stands in on quick exits only', async () => {
    expect(await startFailFinder(true, undefined, () => undefined)(session(3000), null)).toBeNull()
    const fx = startFailFinder(true, '32:vcruntime140.dll,foo.dll', () => undefined)
    expect(await fx(session(3000), null)).toMatchObject({ bits: 32, missing: [{ dll: 'vcruntime140.dll', runtime: 'vc2015' }, { dll: 'foo.dll', runtime: null }] })
    expect(await fx(session(60 * 60_000), null)).toBeNull()
    expect(parseStartFailFixture('d3dx9_43.dll')).toEqual({ bits: 32, dlls: ['d3dx9_43.dll'] })
    expect(parseStartFailFixture('64:a.dll')).toEqual({ bits: 64, dlls: ['a.dll'] })
    expect(() => parseStartFailFixture('64:')).toThrow(/names no DLL/)
  })
})

describe('a real exe on disk', () => {
  it.runIf(process.platform === 'win32')('a copied Windows program missing nothing reports nothing (read only)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-startfail-'))
    try {
      const exe = path.join(dir, 'game.exe')
      fs.copyFileSync(path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'notepad.exe'), exe)
      const real = (await import('../src/main/sessions/startfail-reader')).realDllLookup()
      expect(missingDlls(real, exe, []).missing).toEqual([])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
