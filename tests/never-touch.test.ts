/**
 * The Never touch list: matching rules, add / remove, the settings field and older data.json files
 * (migration: absent means empty), Optimize leaving listed start-up entries out, and the boost never
 * closing or pausing listed programs (or Vizor's engines and anti-cheat), whatever the game's lists say.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addNeverTouch,
  entryForProgram,
  entryForStartup,
  exeKey,
  exeOfPath,
  isAlwaysLeftAlone,
  matchProgram,
  matchStartup,
  neverTouchEntrySchema,
  neverTouchOf,
  removeNeverTouch,
  NEVER_TOUCH_MAX,
  type NeverTouchEntry
} from '../src/shared/never-touch'
import { i18nFor } from '../src/shared/i18n'
import { appDataSchema, settingsSchema, type GameProfile } from '../src/shared/schemas'
import { applySettingsPatch, createDefaultData } from '../src/main/store'
import { loadAppData } from '../src/main/data-migration'
import { buildBoostPlan, PROTECTED_EXES } from '../src/main/boost/plan'
import { buildOptimizePlan, SAFE_MODE_POWER_PLANS, type PlanInput } from '../src/main/optimize/plan'
import type { StartupEntry } from '../src/shared/extras'
import type { BoostConfig } from '../src/shared/schemas'

const t = i18nFor('en').t
const AT = '2026-12-07T10:00:00.000Z'

const prog = (exe: string): NeverTouchEntry => entryForProgram(exe, AT)
const startupEntry = (id: string, exe: string | null): NeverTouchEntry => ({ name: id, exe, startupId: id, added: AT })

describe('never-touch matching', () => {
  it('compares program names ignoring case and a trailing .exe', () => {
    expect(exeKey(' Discord.EXE ')).toBe('discord')
    expect(exeKey('discord')).toBe('discord')
    const list = [prog('Discord.exe')]
    expect(matchProgram(list, 'discord.exe')).toBe(list[0])
    expect(matchProgram(list, 'DISCORD')).toBe(list[0])
    expect(matchProgram(list, 'DiscordPTB.exe')).toBeNull()
    expect(matchProgram(list, '')).toBeNull()
  })

  it('takes the program file from a path or a quoted command path', () => {
    expect(exeOfPath('C:\\Program Files\\Steam\\steam.exe')).toBe('steam.exe')
    expect(exeOfPath('"C:\\x\\Spotify.exe"')).toBe('Spotify.exe')
    expect(exeOfPath(null)).toBeNull()
    expect(exeOfPath('')).toBeNull()
  })

  it('matches a start-up entry by its start-up id first, then by the program it starts', () => {
    const steam = { id: 'hkcu-run:Steam', path: 'C:\\Steam\\steam.exe' }
    expect(matchStartup([startupEntry('hkcu-run:Steam', null)], steam)?.by).toBe('startupId')
    expect(matchStartup([startupEntry('HKCU-RUN:steam', null)], steam)?.by).toBe('startupId')
    expect(matchStartup([prog('Steam.exe')], steam)?.by).toBe('exe')
    expect(matchStartup([prog('Discord.exe')], steam)).toBeNull()
    expect(matchStartup([prog('Steam.exe')], { id: 'hkcu-run:Steam', path: null })).toBeNull()
  })

  it('never matches a start-up entry by a shared helper name, only by its id', () => {
    const discord = { id: 'hkcu-run:Discord', name: 'Discord', path: 'C:\\Users\\a\\AppData\\Local\\Discord\\Update.exe' }
    const slack = { id: 'hkcu-run:Slack', path: 'C:\\Users\\a\\AppData\\Local\\slack\\Update.exe' }
    const stored = entryForStartup(discord, AT)
    expect(stored).toEqual({ name: 'Discord', exe: null, startupId: 'hkcu-run:Discord', added: AT })
    expect(matchStartup([stored], discord)?.by).toBe('startupId')
    expect(matchStartup([stored], slack)).toBeNull()
    // even a program entry named Update.exe does not hide every app started through Update.exe
    expect(matchStartup([prog('Update.exe')], slack)).toBeNull()
  })

  it('keeps the program name of a start-up entry that starts its own program', () => {
    expect(entryForStartup({ id: 'hkcu-run:Steam', name: 'Steam', path: 'C:\\Steam\\steam.exe' }, AT)).toEqual({ name: 'Steam', exe: 'steam.exe', startupId: 'hkcu-run:Steam', added: AT })
  })
})

describe('never-touch list editing', () => {
  it('adds once, keeps the order and removes by position', () => {
    let list = addNeverTouch([], prog('Discord.exe'), t)
    list = addNeverTouch(list, prog('discord'), t)
    list = addNeverTouch(list, startupEntry('hkcu-run:Steam', 'steam.exe'), t)
    list = addNeverTouch(list, startupEntry('HKCU-RUN:Steam', 'steam.exe'), t)
    expect(list.map((e) => e.name)).toEqual(['Discord.exe', 'hkcu-run:Steam'])
    expect(removeNeverTouch(list, 0, t).map((e) => e.name)).toEqual(['hkcu-run:Steam'])
    expect(() => removeNeverTouch(list, 5, t)).toThrow(/number 6/)
  })

  it('refuses to grow past the limit with a plain message', () => {
    const full = Array.from({ length: NEVER_TOUCH_MAX }, (_, i) => prog(`app${i}.exe`))
    expect(() => addNeverTouch(full, prog('one-more.exe'), t)).toThrow(/full \(200 programs\)/)
  })

  it('rejects an entry with neither a program name nor a start-up id, and a name with a folder', () => {
    expect(neverTouchEntrySchema.safeParse({ name: 'x', exe: null, startupId: null, added: AT }).success).toBe(false)
    expect(neverTouchEntrySchema.safeParse({ name: 'x', exe: 'C:\\x\\a.exe', startupId: null, added: AT }).success).toBe(false)
    expect(neverTouchEntrySchema.safeParse(prog('a.exe')).success).toBe(true)
  })
})

describe('never-touch in data.json settings', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  })

  it('reads an older file without the field as an empty list and leaves the file as it is', () => {
    const data = createDefaultData('C:\\zapret')
    expect('neverTouch' in data.settings).toBe(false)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-nevertouch-'))
    dirs.push(dir)
    const file = path.join(dir, 'data.json')
    fs.writeFileSync(file, JSON.stringify(data, null, 2))
    const loaded = loadAppData(file)
    expect(loaded?.migratedFrom).toBeNull()
    expect(loaded && neverTouchOf(loaded.data.settings)).toEqual([])
  })

  it('stores the list through a settings patch and validates it', () => {
    const data = createDefaultData('C:\\zapret')
    const list = [prog('Discord.exe'), startupEntry('hkcu-run:Steam', 'steam.exe')]
    const next = applySettingsPatch(data, { neverTouch: list })
    expect(neverTouchOf(next.settings)).toEqual(list)
    expect(appDataSchema.safeParse(next).success).toBe(true)
    expect(settingsSchema.partial().strict().safeParse({ neverTouch: [{ name: 'x', exe: null, startupId: null, added: AT }] }).success).toBe(false)
    expect(() => applySettingsPatch(data, { neverTouch: Array.from({ length: NEVER_TOUCH_MAX + 1 }, (_, i) => prog(`a${i}.exe`)) })).toThrow()
  })
})

// ---- Optimize my PC --------------------------------------------------------------------------------

const startup = (over: Partial<StartupEntry>): StartupEntry => ({
  id: 'hkcu-run:Steam',
  source: 'hkcu-run',
  name: 'Steam',
  command: 'steam.exe',
  path: 'C:\\Steam\\steam.exe',
  publisher: null,
  enabled: true,
  canChange: true,
  readOnlyReason: null,
  impact: 'high',
  impactNote: 'Game launcher.',
  isSelf: false,
  ...over
})

const boostCfg = (over: Partial<BoostConfig> = {}): BoostConfig => ({ enabled: false, auto: false, closeApps: [], suspendApps: [], raisePriority: false, powerPlan: 'none', relaunchClosed: false, ...over })

function planInput(over: Partial<PlanInput> = {}): PlanInput {
  return {
    id: 'p1',
    at: AT,
    games: [],
    tweaksOf: () => [],
    plans: SAFE_MODE_POWER_PLANS,
    startup: {
      entries: [startup({}), startup({ id: 'hkcu-run:Discord', name: 'Discord', path: 'C:\\Discord\\Update.exe' }), startup({ id: 'hkcu-run:Spotify', name: 'Spotify', path: 'C:\\Spotify\\Spotify.exe' })],
      changes: [],
      problems: [],
      safeMode: false
    },
    doctor: [],
    helperConnected: true,
    problems: [],
    safeMode: false,
    ...over
  }
}

describe('Optimize my PC and the never-touch list', () => {
  it('offers every heavy start-up entry when the list is empty, with what "Never suggest this" needs', () => {
    const p = buildOptimizePlan(planInput())
    expect(p.items.map((i) => i.id)).toEqual(['startup:hkcu-run:Steam', 'startup:hkcu-run:Discord', 'startup:hkcu-run:Spotify'])
    expect(p.items[0]?.startup).toEqual({ id: 'hkcu-run:Steam', name: 'Steam', path: 'C:\\Steam\\steam.exe' })
  })

  it('never lists an entry on the list, and says why under "Left as it is", with how it matched', () => {
    const p = buildOptimizePlan(planInput({ neverTouch: [startupEntry('hkcu-run:Discord', null), prog('spotify')] }))
    expect(p.items.map((i) => i.id)).toEqual(['startup:hkcu-run:Steam'])
    expect(p.skipped).toEqual([
      { kind: 'startup', subject: 'Discord', reason: 'On your never-touch list.', match: 'Matched by its start-up id hkcu-run:Discord.' },
      { kind: 'startup', subject: 'Spotify', reason: 'On your never-touch list.', match: 'Matched by its program name Spotify.exe.' }
    ])
  })

  it('does not name a listed program in what turning the boost on would close', () => {
    const games = [{ id: 'g1', name: 'Arc', boost: boostCfg({ closeApps: ['Discord.exe', 'chrome.exe'], suspendApps: ['Spotify.exe'] }) }]
    const p = buildOptimizePlan(planInput({ games, startup: null, neverTouch: [prog('discord.exe'), prog('Spotify.exe')] }))
    const note = p.items.find((i) => i.kind === 'powerPlan')?.note ?? ''
    expect(note).toContain('chrome.exe')
    expect(note).not.toContain('Discord')
    expect(note).not.toContain('Spotify')
  })
})

// ---- the game boost ----------------------------------------------------------------------------------

const game: GameProfile = {
  id: 'arc',
  name: 'Arc Raiders',
  exe: 'PioneerGame.exe',
  bypassProfileId: null,
  boost: { enabled: true, auto: false, closeApps: ['Discord.exe', 'chrome.exe', 'micboost-engine.exe'], suspendApps: ['Spotify.exe', 'EasyAntiCheat.exe', 'vizor-voice-engine.exe'], raisePriority: false, powerPlan: 'none', relaunchClosed: true },
  gammaPreset: 'off',
  overlay: false
}

const procs = [
  { name: 'PioneerGame.exe', pid: 10 },
  { name: 'Discord.exe', pid: 20 },
  { name: 'chrome.exe', pid: 30 },
  { name: 'Spotify.exe', pid: 40 },
  { name: 'EasyAntiCheat.exe', pid: 50 },
  { name: 'micboost-engine.exe', pid: 60 },
  { name: 'vizor-voice-engine.exe', pid: 70 }
]

describe('the game boost and the never-touch list', () => {
  it('never closes or pauses a listed program, whatever the game lists say, and says so', () => {
    const plan = buildBoostPlan(game, procs, [], new Set(), [], [prog('DISCORD'), startupEntry('hkcu-run:Spotify', 'spotify.exe')])
    expect(plan.close.map((a) => a.name)).toEqual(['chrome.exe'])
    expect(plan.suspend).toEqual([])
    expect(plan.warnings).toContain('Discord.exe is on your never-touch list and will not be closed.')
    expect(plan.warnings).toContain('Spotify.exe is on your never-touch list and will not be paused.')
  })

  it('a start-up-only entry (no program name) does not stop the boost from closing the program', () => {
    const plan = buildBoostPlan(game, procs, [], new Set(), [], [startupEntry('hkcu-run:Discord', null)])
    expect(plan.close.map((a) => a.name)).toEqual(['Discord.exe', 'chrome.exe'])
  })

  it('always leaves Vizor, its voice, mic and picture engines and anti-cheat alone, even with an empty list', () => {
    const plan = buildBoostPlan(game, procs, [], new Set())
    expect(plan.close.map((a) => a.name)).toEqual(['Discord.exe', 'chrome.exe'])
    expect(plan.suspend.map((a) => a.name)).toEqual(['Spotify.exe'])
    for (const n of ['vizor.exe', 'micboost-engine.exe', 'vizor-voice-engine.exe', 'vizor-filter-engine.exe', 'winws.exe', 'EasyAntiCheat.exe', 'EasyAntiCheat_EOS.exe', 'BEService.exe', 'vgc.exe', 'FACEIT.exe']) {
      expect(isAlwaysLeftAlone(n), n).toBe(true)
    }
    expect(isAlwaysLeftAlone('chrome.exe')).toBe(false)
    expect(PROTECTED_EXES.has('vizor-filter-engine.exe')).toBe(true)
  })
})
