/**
 * uxfix: the Doctor's anti-cheat rows in plain words. The vulnerable-driver block list is a finding
 * only for a game whose anti-cheat is documented to need it; for everyone else it is folded information.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAcTable, rowWantsAttention, scanDrivers, type DriverFacts, type GateGameRow } from '../src/shared/acgate'
import { doctorFix } from '../src/shared/doctor-fixes'
import { i18nFor } from '../src/shared/i18n'
import { loadAcTable } from '../src/main/acgate/service'
import { BLOCKLIST_WHY, driverScanChecks, ROW_TODO } from '../src/main/acgate/doctor-rows'
import { CORE_ISOLATION_URI, createAcgateHandlers } from '../src/main/acgate/handlers'
import type { AcGateService } from '../src/main/acgate/service'

const en = i18nFor('en').t
const RES = path.join(__dirname, '..', 'resources')
const table = loadAcTable(RES)
const now = new Date('2026-12-07T00:00:00Z')
const facts = (over: Partial<DriverFacts> = {}): DriverFacts => ({
  drivers: [],
  processes: [],
  testSigning: 'off',
  testSigningWhy: null,
  secureBoot: 'on',
  secureBootWhy: null,
  blocklist: 'on',
  blocklistWhy: null,
  ...over
})
const game = (name: string, productId: string | null, anticheat: string): GateGameRow => ({ gameName: name, productId, anticheat, kernel: true, mode: 'warn', stopBypass: false, risky: [] })
const valorant = game('Valorant', 'vanguard', 'Riot Vanguard, kernel-level')
const fortnite = game('Fortnite', 'eac', 'Easy Anti-Cheat, kernel-level')
const rows = (f: Partial<DriverFacts>, games: GateGameRow[]) => driverScanChecks(scanDrivers(table, facts(f), now, en), games)
const blocklist = (f: Partial<DriverFacts>, games: GateGameRow[]) => rows(f, games).find((r) => r.id === 'acgate-blocklist')

describe('the block list row', () => {
  it('the table names the anti-cheats that need it, each with a source and review date', () => {
    const e = table.system.blocklist.expectedBy
    expect(e.map((x) => x.product)).toEqual(['vanguard'])
    for (const x of e) {
      expect(x.source).toMatch(/riotgames\.com/)
      expect(x.reviewed).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })

  it('off with no game that needs it: neutral information, folded, not a warning', () => {
    const r = blocklist({ blocklist: 'off' }, [fortnite])
    expect(r).toMatchObject({ status: 'pass', info: true, todo: null, title: 'Microsoft Vulnerable Driver Blocklist' })
    expect(r?.detail).toMatch(/None of your games/)
    expect(r && doctorFix(r)).toBeNull()
    expect(blocklist({ blocklist: 'off' }, [])?.info).toBe(true)
  })

  it('off with a Vanguard game: a warning that names the game, says why and exactly how to turn it on', () => {
    const r = blocklist({ blocklist: 'off' }, [fortnite, valorant])
    expect(r?.status).toBe('warn')
    expect(r?.info).toBeUndefined()
    expect(r?.detail).toMatch(/Valorant \(Riot Vanguard, kernel-level\)/)
    expect(r?.detail).not.toMatch(/Fortnite/)
    expect(r?.detail).toMatch(/VAN: RESTRICTION/)
    expect(r?.todo).toMatch(/Windows Security › Device security › Core isolation details/)
    expect(r?.todo).toMatch(/"Microsoft Vulnerable Driver Blocklist" on/)
    expect(r?.todo).toMatch(/never changes it/)
    expect(r && doctorFix(r)).toEqual({ kind: 'core-isolation', label: 'openCoreIsolation' })
    // the citation is kept for the Debug level
    expect(r?.source).toMatch(/error-van-restriction-5/)
  })

  it('on, or unknown: nothing to do', () => {
    expect(blocklist({ blocklist: 'on' }, [valorant])).toMatchObject({ status: 'pass', todo: null })
    expect(blocklist({ blocklist: 'unknown', blocklistWhy: 'not in the registry' }, [valorant])).toMatchObject({ status: 'pass', info: true })
  })

  it('the game-start scan and the forecast only count it for the anti-cheats that need it', () => {
    const r = scanDrivers(table, facts({ blocklist: 'off' }), now, en).rows.find((x) => x.id === 'blocklist')
    if (!r) throw new Error('no blocklist row')
    expect(rowWantsAttention(r, ['vanguard'])).toBe(true)
    expect(rowWantsAttention(r, ['eac'])).toBe(false)
    expect(rowWantsAttention(r, [null])).toBe(false)
    const ts = scanDrivers(table, facts({ testSigning: 'on' }), now, en).rows.find((x) => x.id === 'testsigning')
    if (!ts) throw new Error('no testsigning row')
    expect(rowWantsAttention(ts, ['eac'])).toBe(true)
  })

  it('an expectedBy line must name a product of the table', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(RES, 'anti-cheat-table.json'), 'utf8'))
    raw.system.blocklist.expectedBy[0].product = 'nosuch'
    expect(() => parseAcTable(raw, en)).toThrow(/unknown product "nosuch"/)
  })
})

describe('the other anti-cheat rows', () => {
  it('every table row has a plain "what to do" in both languages, and every expectedBy product a reason', () => {
    const ids = [...table.drivers.map((d) => d.id), 'testsigning', 'secureboot', 'blocklist']
    expect(Object.keys(ROW_TODO).sort()).toEqual([...ids].sort())
    for (const p of table.system.blocklist.expectedBy) expect(BLOCKLIST_WHY[p.product], p.product).toBeDefined()
  })

  it('a finding has a concrete "what to do"; the source stays as the Debug citation', () => {
    const all = rows({ testSigning: 'on', secureBoot: 'off', drivers: [{ name: 'dbk64', path: null, state: 'Running' }, { name: 'WinDivert', path: null, state: 'Running' }] }, [fortnite])
    const by = (id: string) => all.find((r) => r.id === `acgate-${id}`)
    expect(by('testsigning')).toMatchObject({ status: 'warn' })
    expect(by('testsigning')?.todo).toMatch(/bcdedit \/set testsigning off/)
    expect(by('secureboot')?.todo).toMatch(/UEFI\/BIOS/)
    expect(by('cheatengine')?.todo).toMatch(/Close Cheat Engine/)
    expect(by('windivert')?.todo).toMatch(/Stop the bypass before this game/)
    for (const r of all) {
      expect(r.detail).not.toMatch(/Source:/) // Basic shows the plain words only
      expect(r.source).toMatch(/Source: .* \(reviewed \d{4}-\d{2}-\d{2}\)/)
    }
    // buttons only where one helps
    expect(doctorFix(by('windivert') ?? { id: '', group: 'game-ready', status: 'pass' })).toMatchObject({ page: 'games' })
    // planc step 5: the rest are done outside Vizor; the page shows a disabled fix with its reason
    expect(doctorFix(by('cheatengine') ?? { id: '', group: 'game-ready', status: 'pass' })).toEqual({ kind: 'outside' })
    expect(doctorFix(by('testsigning') ?? { id: '', group: 'game-ready', status: 'pass' })).toEqual({ kind: 'outside' })
  })

  it('no user-visible anti-cheat text says GCC or Game Control Center', () => {
    const raw = fs.readFileSync(path.join(RES, 'anti-cheat-table.json'), 'utf8')
    expect(raw).not.toMatch(/\bGCC\b|Game Control Center/)
    for (const lang of ['en', 'tr']) {
      for (const f of ['games.ts', 'doctor.ts']) {
        const text = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'i18n', lang, f), 'utf8')
        expect(text, `${lang}/${f}`).not.toMatch(/\bGCC\b(?!_)|Game Control Center/)
      }
    }
  })
})

describe('Open Core isolation', () => {
  it('opens Windows Security at Core isolation and nothing else', async () => {
    const opened: string[] = []
    const h = createAcgateHandlers({ gate: {} as AcGateService, skipSession: async () => [], openExternal: async (u) => void opened.push(u) })
    await h['acgate:openCoreIsolation']()
    expect(opened).toEqual(['windowsdefender://coreisolation/'])
    expect(CORE_ISOLATION_URI).toBe('windowsdefender://coreisolation/')
  })
})
