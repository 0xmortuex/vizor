/**
 * hvci: Memory integrity advice depends on the person's games. A game whose anti-cheat is documented to
 * need it (Riot Vanguard, FACEIT) means Vizor never suggests turning it off; with no such game the old
 * advice stays. Everything is read-only advice.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildAcProfile, parseAcTable } from '../src/shared/acgate'
import { hvciNeeds, HVCI_WHY, memoryIntegrityInfoAdvice, type HvciNeed } from '../src/shared/hvci-advice'
import { i18nFor } from '../src/shared/i18n'
import { loadAcTable } from '../src/main/acgate/service'
import { memoryIntegrityCheck, parseSetupFacts, type Fact } from '../src/main/setup/checks'
import { hvciFixtureFrom, hvciFixtureReaders, withGuardRunning } from '../src/main/setup/hvci-fixture'
import { SetupChecksService, type SetupReaders } from '../src/main/setup/service'
import { setMainLanguage } from '../src/main/i18n'
import type { RegRead } from '../src/main/boost2/logic'
import type { GamePreset } from '../src/shared/preset-schema'

const en = i18nFor('en').t
const tr = i18nFor('tr').t
const RES = path.join(__dirname, '..', 'resources')
const table = loadAcTable(RES)
const preset = (id: string): GamePreset => JSON.parse(fs.readFileSync(path.join(RES, 'game-presets', `${id}.json`), 'utf8')) as GamePreset

const ok = <T>(value: T): Fact<T> => ({ ok: true, value })
const fail = <T>(error: string): Fact<T> => ({ ok: false, error })
const regOn = ok<RegRead>({ present: true, type: 'REG_DWORD', data: 1 })
const regOff = ok<RegRead>({ present: true, type: 'REG_DWORD', data: 0 })
const running = ok([2])
const notRunning = ok([0])

const valorantNeeds = (): HvciNeed[] => hvciNeeds(table, [{ name: 'Valorant', productId: 'vanguard' }])
const PATH_EN = 'Windows Security > Device security > Core isolation details'
const PATH_TR = 'Windows Güvenliği > Cihaz güvenliği > Çekirdek yalıtımı ayrıntıları'

afterEach(() => setMainLanguage('en'))

describe('the table', () => {
  it('names Riot Vanguard and FACEIT as needing Memory integrity, each with a source and review date, and nothing else', () => {
    const lines = table.memoryIntegrity.neededBy
    expect(lines.map((l) => l.product)).toEqual(['vanguard', 'faceit'])
    for (const l of lines) {
      expect(l.source.length).toBeGreaterThan(20)
      expect(l.reviewed).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    expect(lines[0]?.source).toContain('error-van-restriction-5')
    expect(lines[1]?.source).toContain('support.faceit.com')
    // a plain-words reason in both languages for each line
    for (const l of lines) {
      const key = HVCI_WHY[l.product]
      expect(key).toBeDefined()
      if (key) expect(tr(key)).not.toBe(en(key))
    }
  })

  it('refuses a line that names a product the table does not have', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(RES, 'anti-cheat-table.json'), 'utf8')) as { memoryIntegrity: { neededBy: { product: string }[] } }
    const first = raw.memoryIntegrity.neededBy[0]
    if (!first) throw new Error('the table has no memoryIntegrity line')
    first.product = 'nosuchac'
    expect(() => parseAcTable(raw, en)).toThrow(/nosuchac/)
  })

  it('refuses a table without the section (no silent empty list)', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(RES, 'anti-cheat-table.json'), 'utf8')) as Record<string, unknown>
    delete raw['memoryIntegrity']
    expect(() => parseAcTable(raw, en)).toThrow(/memoryIntegrity/)
  })
})

describe('which library games need it', () => {
  it('Valorant and League of Legends (Riot Vanguard through their research data) need it; Fortnite (Easy Anti-Cheat), Roblox and an unknown game do not', () => {
    const product = (id: string) => buildAcProfile(preset(id), table, en).productId
    expect(product('valorant')).toBe('vanguard')
    expect(product('league-of-legends')).toBe('vanguard')
    const needs = hvciNeeds(table, [
      { name: 'Valorant', productId: product('valorant') },
      { name: 'Fortnite', productId: 'eac' },
      { name: 'Roblox', productId: product('roblox') },
      { name: 'My game', productId: null },
      { name: 'League of Legends', productId: product('league-of-legends') }
    ])
    expect(needs.map((n) => n.game)).toEqual(['Valorant', 'League of Legends'])
    expect(needs[0]?.product).toBe('Riot Vanguard')
  })

  it('a FACEIT game needs it too', () => {
    expect(hvciNeeds(table, [{ name: 'CS2 on FACEIT', productId: 'faceit' }]).map((n) => n.product)).toEqual(['FACEIT Anti-Cheat'])
  })

  it('no games, or none with such an anti-cheat: nothing', () => {
    expect(hvciNeeds(table, [])).toEqual([])
    expect(hvciNeeds(table, [{ name: 'Apex', productId: 'eac' }, { name: 'PUBG', productId: 'battleye' }])).toEqual([])
  })
})

describe('the setup check with a game that needs it', () => {
  const offAdvice = /Memory integrity: Off|less protected|If you still want to try/

  it('on: "ok", says it is kept on because of Valorant, and never suggests turning it off', () => {
    const r = memoryIntegrityCheck(running, regOn, valorantNeeds())
    expect(r.verdict).toBe('ok')
    expect(r.status).toBe('pass')
    expect(r.todo).toBeNull()
    expect(r.settingsUri).toBeNull()
    expect(r.detail).toContain('Valorant (Riot Vanguard)')
    expect(r.detail).toContain('does not suggest turning it off')
    expect(r.detail).toContain('VAN: RESTRICTION')
    expect(r.source).toContain('error-van-restriction-5')
  })

  it('turned on but not running until the restart: still "ok", kept on', () => {
    const r = memoryIntegrityCheck(notRunning, regOn, valorantNeeds())
    expect(r.verdict).toBe('ok')
    expect(r.detail).toMatch(/next restart/)
    expect(r.detail).toContain('Valorant')
  })

  it('off: a problem that says Valorant needs it on, with the exact Windows setting path and the Windows Security page', () => {
    const r = memoryIntegrityCheck(notRunning, regOff, valorantNeeds())
    expect(r.verdict).toBe('problem')
    expect(r.detail).toContain('needs to be on for Valorant (Riot Vanguard)')
    expect(r.todo).toContain(`${PATH_EN} and set Memory integrity to On`)
    expect(r.todo).toContain('never changes it')
    expect(r.todo).not.toMatch(offAdvice)
    expect(r.settingsUri).toBe('ms-settings:windowsdefender')
  })

  it('Windows Security unreadable: registry on is "ok" (kept on); registry off is "unknown" with the path; both unreadable is "unknown" with both errors', () => {
    const g = fail<number[]>('Invalid namespace')
    const on = memoryIntegrityCheck(g, regOn, valorantNeeds())
    expect(on.verdict).toBe('ok')
    expect(on.detail).toContain('Invalid namespace')
    expect(on.detail).toContain('Valorant')
    const off = memoryIntegrityCheck(g, ok<RegRead>({ present: false }), valorantNeeds())
    expect(off.verdict).toBe('unknown')
    expect(off.detail).toContain('Invalid namespace')
    expect(off.detail).toContain(PATH_EN)
    const both = memoryIntegrityCheck(g, fail('reg.exe failed'), valorantNeeds())
    expect(both.verdict).toBe('unknown')
    expect(both.detail).toContain('Invalid namespace')
    expect(both.detail).toContain('reg.exe failed')
    expect(both.detail).toContain('Valorant')
    for (const r of [on, off, both]) expect(`${r.detail} ${r.todo ?? ''}`).not.toMatch(offAdvice)
  })

  it('in Turkish: kept on / turn on, with the Turkish setting path', () => {
    setMainLanguage('tr')
    const kept = memoryIntegrityCheck(running, regOn, valorantNeeds())
    expect(kept.detail).toContain('Valorant (Riot Vanguard) için gerekli olduğundan Vizor bunu kapatmanızı önermez')
    const off = memoryIntegrityCheck(notRunning, regOff, valorantNeeds())
    expect(off.detail).toContain('Valorant (Riot Vanguard) için açık olması gerekiyor')
    expect(off.todo).toContain(PATH_TR)
    expect(off.todo).toContain('Bellek bütünlüğünü Açık yapın')
  })

  it('without such a game the advice is as before: on is a trade-off problem that names turning it off', () => {
    const r = memoryIntegrityCheck(running, regOn, [])
    expect(r.verdict).toBe('problem')
    expect(r.todo).toMatch(/Memory integrity: Off/)
    expect(memoryIntegrityCheck(notRunning, regOff, []).verdict).toBe('ok')
    // the same with only an Easy Anti-Cheat game
    expect(memoryIntegrityCheck(running, regOn, hvciNeeds(table, [{ name: 'Fortnite', productId: 'eac' }])).todo).toMatch(/Memory integrity: Off/)
  })
})

describe('the Boost info row advice', () => {
  it('null without such a game (the row keeps its usual advice)', () => {
    expect(memoryIntegrityInfoAdvice('on', [], en)).toBeNull()
  })

  it('on: kept on because of the game; off: turn it on with the path; unknown: check it', () => {
    const needs = valorantNeeds()
    const on = memoryIntegrityInfoAdvice('on', needs, en) ?? ''
    expect(on).toContain('Kept on: it is needed for Valorant (Riot Vanguard)')
    expect(on).toContain('does not suggest turning it off')
    const off = memoryIntegrityInfoAdvice('off', needs, en) ?? ''
    expect(off).toContain('needed for Valorant (Riot Vanguard), but it is off')
    expect(off).toContain(`${PATH_EN} > Memory integrity: On`)
    const unknown = memoryIntegrityInfoAdvice('unknown', needs, en) ?? ''
    expect(unknown).toContain('Check that it is on')
    expect(memoryIntegrityInfoAdvice('off', needs, tr)).toContain(`${PATH_TR} > Bellek bütünlüğü: Açık`)
  })

  it('names each anti-cheat reason once for two Vanguard games', () => {
    const needs = hvciNeeds(table, [
      { name: 'Valorant', productId: 'vanguard' },
      { name: 'League of Legends', productId: 'vanguard' }
    ])
    const text = memoryIntegrityInfoAdvice('on', needs, en) ?? ''
    expect(text).toContain('Valorant (Riot Vanguard), League of Legends (Riot Vanguard)')
    expect(text.match(/VAN: RESTRICTION/g)?.length).toBe(1)
  })
})

describe('the service and the screenshot fixture', () => {
  const script = (guard: number[]) => `GCCSETUP1 ${JSON.stringify({ ram: { rows: [], err: null }, guard: { running: guard, err: null }, parts: { rows: [], err: null } })}\r\n`
  const readers = (over: Partial<SetupReaders> = {}): SetupReaders => ({
    displays: () => [],
    script: () => Promise.resolve(script([0])),
    storage: () => Promise.resolve(''),
    hvciRegistry: () => Promise.resolve({ present: true, type: 'REG_DWORD', data: 0 }),
    games: () => Promise.resolve([]),
    ...over
  })

  it('the service passes the needs to the row', async () => {
    const svc = new SetupChecksService({ readers: readers(), now: () => new Date(), log: () => undefined, hvciNeeds: valorantNeeds })
    const row = (await svc.get()).checks.find((c) => c.id === 'memory-integrity')
    expect(row?.verdict).toBe('problem')
    expect(row?.detail).toContain('Valorant')
  })

  it('a broken anti-cheat table is an error, not "no games need it"', async () => {
    const svc = new SetupChecksService({
      readers: readers(),
      now: () => new Date(),
      log: () => undefined,
      hvciNeeds: () => {
        throw new Error('anti-cheat table unreadable')
      }
    })
    await expect(svc.get()).rejects.toThrow('anti-cheat table unreadable')
  })

  it('the fixture works only in safe mode, only for "on"/"off", and rewrites only the Device Guard part', async () => {
    expect(hvciFixtureFrom(false, 'on')).toBeNull()
    expect(hvciFixtureFrom(true, undefined)).toBeNull()
    expect(hvciFixtureFrom(true, 'on')).toBe('on')
    expect(() => hvciFixtureFrom(true, 'yes')).toThrow(/"on" or "off"/)
    const out = withGuardRunning(`noise\r\n${script([0])}`, [2])
    const facts = parseSetupFacts(out)
    expect(facts.guardRunning).toEqual({ ok: true, value: [2] })
    expect(facts.ram).toEqual({ ok: true, value: [] })
    expect(() => withGuardRunning('nothing', [2])).toThrow(/no answer line/)
    const r = hvciFixtureReaders(readers(), 'on')
    expect(await r.hvciRegistry()).toEqual({ present: true, type: 'REG_DWORD', data: 1 })
  })
})
