/**
 * guard: Windows Security rows. Only the parsers and the row logic; nothing here runs PowerShell or reads this PC.
 */
import { describe, expect, it } from 'vitest'
import { avOn, DEFENDER_PRODUCT_EXE, gameBlocks, guardChecks, guardFixture, otherAvOn, parseGuardOutput, type GuardFacts } from '../src/main/guard/read'
import { doctorFix } from '../src/shared/doctor-fixes'

const games = [
  { name: 'The Sims 4', exe: 'TS4_x64.exe' },
  { name: 'Valorant', exe: 'VALORANT-Win64-Shipping.exe' }
]
const defender = (state: number) => ({ name: 'Windows Defender', state, exe: DEFENDER_PRODUCT_EXE })
const first = <T,>(rows: readonly T[]): T => {
  const row = rows[0]
  if (row === undefined) throw new Error('no row')
  return row
}
const fine: GuardFacts = { av: [defender(0x061100)], avError: null, rtp: true, rtpError: null, blocks: [], blocksError: null }

describe('parseGuardOutput', () => {
  it('reads the script output of this PC (Defender on, no blocks)', () => {
    const f = parseGuardOutput('{"av":[{"name":"Windows Defender","state":397568,"exe":"windowsdefender://"}],"avError":null,"rtp":true,"rtpError":null,"blocks":[],"blocksError":null}\r\n')
    expect(f).toEqual(fine)
  })

  it('takes a lone object as a one-item list (PowerShell 5) and keeps errors as text', () => {
    const f = parseGuardOutput(
      JSON.stringify({ av: null, avError: 'Invalid namespace', rtp: null, rtpError: '0x800106ba', blocks: { at: '2026-12-15T20:14:03.000Z', process: 'C:\\Games\\TS4_x64.exe', path: 'C:\\Users\\a\\Documents\\x.sav' }, blocksError: null })
    )
    expect(f.av).toBeNull()
    expect(f.rtpError).toBe('0x800106ba')
    expect(f.blocks).toHaveLength(1)
  })

  it('raises on output it does not know', () => {
    expect(() => parseGuardOutput('')).toThrow()
    expect(() => parseGuardOutput('{"av":[],"avError":null,"rtp":"yes","rtpError":null,"blocks":[],"blocksError":null}')).toThrow()
    expect(() => parseGuardOutput('{"av":[],"avError":null,"rtp":true,"rtpError":null,"blocks":[{"at":"x","process":"a","path":"b"}],"blocksError":null}')).toThrow()
  })
})

describe('productState', () => {
  it('decodes on and off', () => {
    expect(avOn(0x061100)).toBe(true) // Defender on (397568)
    expect(avOn(0x060100)).toBe(false) // Defender off
    expect(avOn(0x041000)).toBe(true) // a third-party product on
    expect(avOn(0x040000)).toBe(false)
  })

  it('finds another antivirus that is on, never Defender', () => {
    expect(otherAvOn([defender(0x061100)])).toBeNull()
    expect(otherAvOn([defender(0x060100), { name: 'Other AV', state: 0x040000, exe: 'C:\\av.exe' }])).toBeNull()
    expect(otherAvOn([defender(0x060100), { name: 'Other AV', state: 0x041000, exe: 'C:\\av.exe' }])?.name).toBe('Other AV')
  })
})

describe('gameBlocks', () => {
  it('matches games by file name, one per game, newest first', () => {
    const blocks = [
      { at: '2026-12-10T10:00:00.000Z', process: 'C:\\EA\\The Sims 4\\Game\\Bin\\ts4_x64.exe', path: 'C:\\Users\\a\\Documents\\Electronic Arts\\x' },
      { at: '2026-12-12T10:00:00.000Z', process: 'C:\\EA\\The Sims 4\\Game\\Bin\\TS4_x64.exe', path: 'C:\\Users\\a\\Documents\\Electronic Arts\\y' },
      { at: '2026-12-14T10:00:00.000Z', process: 'C:\\Riot\\VALORANT-Win64-Shipping.exe', path: 'C:\\Users\\a\\Documents\\v' },
      { at: '2026-12-15T10:00:00.000Z', process: 'C:\\Windows\\notepad.exe', path: 'C:\\Users\\a\\Documents\\n.txt' }
    ]
    const out = gameBlocks(blocks, games)
    expect(out.map((b) => [b.game.name, b.block.at])).toEqual([
      ['Valorant', '2026-12-14T10:00:00.000Z'],
      ['The Sims 4', '2026-12-12T10:00:00.000Z']
    ])
  })

  it('names every game that shares the file name, since the event cannot tell them apart', () => {
    const two = [
      { name: 'Game A', exe: 'launcher.exe' },
      { name: 'Game B', exe: 'Launcher.exe' }
    ]
    const out = gameBlocks([{ at: '2026-12-14T10:00:00.000Z', process: 'C:\\A\\launcher.exe', path: 'C:\\Users\\a\\Documents\\x' }], two)
    expect(out.map((b) => b.game.name)).toEqual(['Game A / Game B'])
  })
})

describe('guardChecks', () => {
  it('shows nothing when all is fine', () => {
    expect(guardChecks(fine, games)).toEqual([])
  })

  it('warns when real-time protection is off and no other antivirus is on', () => {
    const rows = guardChecks({ ...fine, av: [defender(0x060100)], rtp: false }, games)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'guard-rtp', status: 'warn', title: 'Real-time virus protection is off' })
    expect(doctorFix(first(rows))).toEqual({ kind: 'windows-security', page: 'threat', label: 'openWindowsSecurity' })
  })

  it('says nothing about Defender while another antivirus is on, even when Defender could not be read', () => {
    const other = { name: 'Other AV', state: 0x041000, exe: 'C:\\av.exe' }
    expect(guardChecks({ ...fine, av: [defender(0x060100), other], rtp: false }, games)).toEqual([])
    expect(guardChecks({ ...fine, av: [other], rtp: null, rtpError: '0x800106ba' }, games)).toEqual([])
  })

  it('reports a read error instead of saying fine', () => {
    const noMp = guardChecks({ ...fine, rtp: null, rtpError: '0x800106ba' }, games)
    expect(noMp[0]).toMatchObject({ id: 'guard-rtp', title: 'Virus protection could not be checked', detail: 'Could not be read: 0x800106ba' })
    // Defender off, but Security Center could not say whether another antivirus is on
    const noWsc = guardChecks({ ...fine, av: null, avError: 'Invalid namespace', rtp: false }, games)
    expect(noWsc[0]).toMatchObject({ id: 'guard-rtp', detail: 'Could not be read: Invalid namespace' })
    // Defender on: Security Center not being readable does not matter
    expect(guardChecks({ ...fine, av: null, avError: 'Invalid namespace' }, games)).toEqual([])
    const noLog = guardChecks({ ...fine, blocks: null, blocksError: 'Access denied' }, games)
    expect(noLog[0]).toMatchObject({ id: 'guard-cfa-read', detail: 'Could not be read: Access denied' })
    expect(doctorFix(first(noLog))).toBeNull()
  })

  it('names the blocked game and the folder, with "Allow this game"', () => {
    const rows = guardChecks({ ...fine, blocks: [{ at: '2026-12-15T20:14:00.000Z', process: 'D:\\EA\\TS4_x64.exe', path: 'C:\\Users\\a\\Documents\\Electronic Arts\\The Sims 4\\Options.ini' }] }, games)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'guard-cfa:ts4_x64.exe', title: 'Ransomware protection stopped The Sims 4 from saving' })
    expect(first(rows).detail).toContain('C:\\Users\\a\\Documents\\Electronic Arts\\The Sims 4. Your progress may not be saved.')
    expect(first(rows).todo).toContain('TS4_x64.exe')
    expect(doctorFix(first(rows))).toEqual({ kind: 'windows-security', page: 'allowApp', label: 'allowGame' })
  })

  it('the fixture shows both rows through the same logic', () => {
    const rows = guardChecks(guardFixture(games, Date.parse('2026-12-16T12:00:00Z')), games)
    expect(rows.map((r) => r.id)).toEqual(['guard-rtp', 'guard-cfa:ts4_x64.exe'])
  })
})
