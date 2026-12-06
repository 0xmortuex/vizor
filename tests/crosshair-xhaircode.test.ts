/**
 * xhaircode: share codes (round trip, garbled, future version, every problem listed) and the
 * crosshair library API (list / get by id, CRUD through the store, old data files).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CrosshairCodeError, crc16, decodeShareCode, encodeShareCode, fromBase64Url, parseCrosshairText, SHARE_CODE_PREFIX, toBase64Url } from '../src/shared/crosshair-codes'
import { getCrosshair, listCrosshairs } from '../src/shared/crosshair-library'
import { DEFAULT_CROSSHAIR_SPEC, STOCK_CROSSHAIRS } from '../src/shared/crosshair-presets'
import { CROSSHAIR_LIMITS, CROSSHAIR_STYLES, type CrosshairSpec } from '../src/shared/schemas'
import { i18nFor } from '../src/shared/i18n'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { loadAppData } from '../src/main/data-migration'
import { removeCrosshair, upsertCrosshair } from '../src/main/store'
import { legacyDefaultData } from './legacy-data'

const en = i18nFor('en')
const tr = i18nFor('tr')

/** A small seeded generator so the "random" specs are the same on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function randomSpec(r: () => number): CrosshairSpec {
  const L = CROSSHAIR_LIMITS
  const int = (min: number, max: number): number => min + Math.floor(r() * (max - min + 1))
  const hex = (): string => `#${Array.from({ length: 3 }, () => int(0, 255).toString(16).padStart(2, '0')).join('')}`
  const size = int(L.gridSize.min, L.gridSize.max)
  return {
    style: CROSSHAIR_STYLES[int(0, CROSSHAIR_STYLES.length - 1)] ?? 'cross',
    armLength: int(L.armLength.min, L.armLength.max),
    thickness: int(L.thickness.min, L.thickness.max),
    gap: int(L.gap.min, L.gap.max),
    outline: { enabled: r() < 0.5, color: hex(), thickness: int(L.outlineThickness.min, L.outlineThickness.max) },
    centerDot: { enabled: r() < 0.5, size: int(L.dotSize.min, L.dotSize.max) },
    opacity: int(10, 100) / 100,
    color: hex(),
    scale: int(50, 400) / 100,
    rotation: int(L.rotation.min, L.rotation.max),
    shadow: r() < 0.5,
    grid: { size, cells: Array.from({ length: size * size }, () => (r() < 0.4 ? '1' : '0')).join('') }
  }
}

/** A code with a correct checksum around any body bytes (to reach the checks after the CRC). */
function codeFromBody(body: number[]): string {
  const crc = crc16(Uint8Array.from(body))
  return SHARE_CODE_PREFIX + toBase64Url(Uint8Array.from([...body, crc >> 8, crc & 0xff]))
}

describe('share code round trip', () => {
  it('300 random valid crosshairs come back exactly', () => {
    const r = rng(42)
    for (let i = 0; i < 300; i++) {
      const s = randomSpec(r)
      const code = encodeShareCode(s)
      expect(code).toMatch(/^VIZOR-XH1-[A-Za-z0-9_-]+$/)
      expect(decodeShareCode(code, en.t)).toEqual(s)
    }
  })

  it('a code survives being pasted with spaces and line breaks around and inside it', () => {
    const code = encodeShareCode(DEFAULT_CROSSHAIR_SPEC)
    const messy = `  ${code.slice(0, 12)}\n ${code.slice(12)}\t\n`
    expect(parseCrosshairText(messy, en.t)).toEqual({ name: en.t('crosshair.importedName'), spec: DEFAULT_CROSSHAIR_SPEC })
  })
})

describe('bad codes are refused with a sentence, never half-read', () => {
  const good = encodeShareCode(DEFAULT_CROSSHAIR_SPEC)
  const body = Array.from(fromBase64Url(good.slice(SHARE_CODE_PREFIX.length)).subarray(0, -2))

  it('every single-character change of the payload is caught', () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const payload = good.slice(SHARE_CODE_PREFIX.length)
    const silent = new Set<number>()
    for (let i = 0; i < payload.length; i++) {
      for (const ch of alphabet) {
        if (ch === payload[i]) continue
        const changed = SHARE_CODE_PREFIX + payload.slice(0, i) + ch + payload.slice(i + 1)
        let decoded: CrosshairSpec
        try {
          decoded = decodeShareCode(changed, en.t)
        } catch (err) {
          expect(err).toBeInstanceOf(CrosshairCodeError)
          continue
        }
        // The last character carries padding bits that base64url ignores: only then may it still decode, and to the same crosshair.
        expect(decoded).toEqual(DEFAULT_CROSSHAIR_SPEC)
        silent.add(i)
      }
    }
    expect([...silent].every((i) => i === payload.length - 1)).toBe(true)
  })

  it('a cut-off code is refused', () => {
    for (let n = 1; n < good.length - SHARE_CODE_PREFIX.length; n++) {
      expect(() => decodeShareCode(good.slice(0, good.length - n), en.t)).toThrow(CrosshairCodeError)
    }
  })

  it('garbage, other apps\' codes and wrong characters say what is wrong', () => {
    expect(() => decodeShareCode('', en.t)).toThrow(/empty/)
    expect(() => decodeShareCode('0;P;c;5;h;0', en.t)).toThrow(/not a Vizor crosshair code/)
    expect(() => decodeShareCode('VIZOR-RC1-AAAA', en.t)).toThrow(/is not a crosshair code/)
    expect(() => decodeShareCode('VIZOR-XH1-abc$def', en.t)).toThrow(/characters/)
  })

  it('a code from a newer format version names the version and changes nothing', () => {
    const future = good.replace('VIZOR-XH1-', 'VIZOR-XH2-')
    expect(() => decodeShareCode(future, en.t)).toThrow(/format version 2, made by a newer version/)
    expect(() => decodeShareCode(future, tr.t)).toThrow(/biçim sürümü 2/)
  })

  it('an intact code with values out of range lists every problem, not only the first', () => {
    const bad = [...body]
    bad[1] = 200 // armLength > 40
    bad[2] = 0 // thickness < 1
    bad[7] = 250 // opacity 2.5
    let message = ''
    try {
      decodeShareCode(codeFromBody(bad), en.t)
    } catch (err) {
      expect(err).toBeInstanceOf(CrosshairCodeError)
      message = (err as Error).message
    }
    expect(message).toMatch(/armLength/)
    expect(message).toMatch(/thickness/)
    expect(message).toMatch(/opacity/)
  })

  it('a pasted file with several mistakes lists them all', () => {
    const file = JSON.stringify({ format: 'vizor-crosshair', version: 1, name: '', spec: { ...DEFAULT_CROSSHAIR_SPEC, gap: 99, color: 'red' } })
    let message = ''
    try {
      parseCrosshairText(file, en.t)
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toMatch(/name/)
    expect(message).toMatch(/spec\.gap/)
    expect(message).toMatch(/spec\.color/)
  })
})

describe('crosshair library API', () => {
  const saved = (id: string, name: string) => ({ id, name, spec: DEFAULT_CROSSHAIR_SPEC })

  it('lists saved crosshairs first, then every stock preset, each by a unique id', () => {
    const list = listCrosshairs([saved('user-a', 'A'), saved('user-b', 'B')], en.t)
    expect(list.slice(0, 2).map((e) => [e.id, e.name, e.stock])).toEqual([
      ['user-a', 'A', false],
      ['user-b', 'B', false]
    ])
    expect(list.slice(2).map((e) => e.id)).toEqual(STOCK_CROSSHAIRS.map((c) => c.id))
    expect(list.slice(2).every((e) => e.stock)).toBe(true)
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length)
  })

  it('stock names follow the language; saved names do not change', () => {
    const enList = listCrosshairs([saved('user-a', 'Mine')], en.t)
    const trList = listCrosshairs([saved('user-a', 'Mine')], tr.t)
    expect(trList[0]?.name).toBe('Mine')
    expect(trList.slice(1).some((e, i) => e.name !== enList[i + 1]?.name)).toBe(true)
  })

  it('gets one by id, and raises for an id that does not exist', () => {
    const stock = STOCK_CROSSHAIRS[0]
    if (!stock) throw new Error('no stock crosshairs')
    expect(getCrosshair([], stock.id, en.t)).toMatchObject({ id: stock.id, stock: true, spec: stock.spec })
    expect(getCrosshair([saved('user-a', 'A')], 'user-a', en.t)).toEqual({ id: 'user-a', name: 'A', stock: false, spec: DEFAULT_CROSSHAIR_SPEC })
    expect(() => getCrosshair([], 'user-gone', en.t)).toThrow(/"user-gone" no longer exists/)
  })

  it('follows create, rename and delete in the store', () => {
    let d = upsertCrosshair(legacyDefaultData(), saved('user-a', 'A'))
    d = upsertCrosshair(d, saved('user-b', 'B'))
    d = upsertCrosshair(d, saved('user-a', 'A2'))
    d = removeCrosshair(d, 'user-b')
    const mine = listCrosshairs(d.crosshairs, en.t).filter((e) => !e.stock)
    expect(mine.map((e) => [e.id, e.name])).toEqual([['user-a', 'A2']])
  })

  it('crosshair:list takes no arguments', () => {
    expect(validateIpcArgs('crosshair:list', [])).toEqual([])
    expect(() => validateIpcArgs('crosshair:list', ['x'])).toThrow()
  })
})

describe('existing data files keep loading', () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  it('a current data.json with saved crosshairs loads and lists them', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xhaircode-'))
    const file = path.join(dir, 'data.json')
    const data = upsertCrosshair(legacyDefaultData(), { id: 'user-old', name: 'Old one', spec: DEFAULT_CROSSHAIR_SPEC })
    fs.writeFileSync(file, JSON.stringify(data))
    const loaded = loadAppData(file)
    expect(loaded?.migratedFrom).toBeNull()
    expect(listCrosshairs(loaded?.data.crosshairs ?? [], en.t)[0]).toMatchObject({ id: 'user-old', name: 'Old one', stock: false })
  })
})
