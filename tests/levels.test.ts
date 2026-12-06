/**
 * Detail levels (src/shared/levels.ts): Basic / Advanced / Debug, the migration of the older Simple /
 * Advanced mode, the gating rule, and data.json files of every older shape still loading.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAppData } from '../src/main/data-migration'
import { applySettingsPatch, createDefaultData } from '../src/main/store'
import { effectiveLevel, effectiveUiLevel, levelAllows, levelPatch, uiLevelPatch, DETAIL_LEVELS } from '../src/shared/levels'
import { effectiveNavLayout } from '../src/shared/nav'
import { appDataSchema, settingsSchema } from '../src/shared/schemas'
import { legacyDefaultData } from './legacy-data'

const dirs: string[] = []
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-levels-test-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

/** A data.json as the version before the levels wrote it, with the given uiMode (undefined: none at all). */
function oldFile(uiMode: 'simple' | 'advanced' | undefined, version: 2 | 3 = 3): string {
  const d = legacyDefaultData()
  const settings: Record<string, unknown> = { ...d.settings, uiMode }
  delete settings['uiLevel']
  if (uiMode === undefined) delete settings['uiMode']
  const file = path.join(tmp(), 'data.json')
  if (version === 2) {
    delete settings['crosshair']
    fs.writeFileSync(file, JSON.stringify({ version: 2, settings, bypassProfiles: d.bypassProfiles, games: d.games, library: d.library }))
  } else {
    fs.writeFileSync(file, JSON.stringify({ ...d, settings }))
  }
  return file
}

describe('migration of the older Simple / Advanced mode', () => {
  it("'simple' becomes Basic", () => {
    expect(effectiveUiLevel({ uiMode: 'simple' })).toBe('basic')
    expect(effectiveLevel({ uiMode: 'simple' })).toBe('basic')
  })
  it("'advanced' stays Advanced", () => {
    expect(effectiveUiLevel({ uiMode: 'advanced' })).toBe('advanced')
  })
  it('a file from before any mode existed keeps the full interface (Advanced)', () => {
    expect(effectiveUiLevel({})).toBe('advanced')
  })
  it('the new uiLevel wins over the older uiMode', () => {
    expect(effectiveUiLevel({ uiMode: 'advanced', uiLevel: 'basic' })).toBe('basic')
    expect(effectiveUiLevel({ uiMode: 'simple', uiLevel: 'advanced' })).toBe('advanced')
  })
})

describe('Debug', () => {
  it('only counts while Advanced is on', () => {
    expect(effectiveLevel({ uiLevel: 'advanced', uiDebug: true })).toBe('debug')
    expect(effectiveLevel({ uiLevel: 'basic', uiDebug: true })).toBe('basic')
    expect(effectiveLevel({ uiMode: 'simple', uiDebug: true })).toBe('basic')
    expect(effectiveLevel({ uiLevel: 'advanced', uiDebug: false })).toBe('advanced')
  })
  it('the Basic | Advanced switch keeps the Debug choice; turning on Debug turns on Advanced', () => {
    expect(uiLevelPatch('basic')).toEqual({ uiLevel: 'basic' })
    expect(levelPatch('debug')).toEqual({ uiLevel: 'advanced', uiDebug: true })
    expect(levelPatch('advanced')).toEqual({ uiLevel: 'advanced' })
  })
})

describe('gating', () => {
  it('shows something at its own level and above, never below', () => {
    const table = DETAIL_LEVELS.map((current) => DETAIL_LEVELS.map((min) => levelAllows(current, min)))
    expect(table).toEqual([
      [true, false, false], // Basic
      [true, true, false], // Advanced
      [true, true, true] // Debug
    ])
  })
})

describe('data.json', () => {
  it('a new install starts in Basic with the grouped sidebar, and writes no uiMode', () => {
    const d = createDefaultData('C:\\zapret')
    expect(appDataSchema.safeParse(d).success).toBe(true)
    expect(d.settings.uiLevel).toBe('basic')
    expect(d.settings.uiMode).toBeUndefined()
    expect(effectiveLevel(d.settings)).toBe('basic')
    expect(effectiveNavLayout(d.settings)).toBe('grouped')
  })

  it.each([
    ['simple', 'basic'],
    ['advanced', 'advanced'],
    [undefined, 'advanced']
  ] as const)('a version 3 file with uiMode %s loads unchanged and is %s', (uiMode, level) => {
    const file = oldFile(uiMode)
    const before = fs.readFileSync(file)
    const loaded = loadAppData(file)
    if (!loaded) throw new Error('the file did not load')
    expect(loaded.migratedFrom).toBeNull()
    expect(loaded.data.settings.uiMode).toBe(uiMode)
    expect(effectiveLevel(loaded.data.settings)).toBe(level)
    // loading does not rewrite the file
    expect(fs.readFileSync(file).equals(before)).toBe(true)
  })

  it('a version 2 file migrates and stays Advanced', () => {
    const loaded = loadAppData(oldFile(undefined, 2))
    if (!loaded) throw new Error('the file did not load')
    expect(loaded.migratedFrom).toBe(2)
    expect(effectiveLevel(loaded.data.settings)).toBe('advanced')
  })

  it('a file with the older sidebar favourites still loads', () => {
    const d = legacyDefaultData()
    const file = path.join(tmp(), 'data.json')
    fs.writeFileSync(file, JSON.stringify({ ...d, settings: { ...d.settings, uiMode: 'advanced', navFavourites: ['dashboard', 'doctor'] } }))
    expect(loadAppData(file)?.data.settings.navFavourites).toEqual(['dashboard', 'doctor'])
  })

  it('the level, Debug and layout are saved through the settings patch and validated', () => {
    const d = legacyDefaultData()
    const next = applySettingsPatch(d, { uiLevel: 'advanced', uiDebug: true, navLayout: 'rail' })
    expect(effectiveLevel(next.settings)).toBe('debug')
    expect(effectiveNavLayout(next.settings)).toBe('rail')
    expect(settingsSchema.safeParse({ ...next.settings, uiLevel: 'debug' }).success).toBe(false)
    expect(settingsSchema.safeParse({ ...next.settings, uiLevel: 'expert' }).success).toBe(false)
    expect(settingsSchema.safeParse({ ...next.settings, navLayout: 'tabs' }).success).toBe(false)
    expect(settingsSchema.safeParse({ ...next.settings, uiDebug: 'yes' }).success).toBe(false)
  })
})
