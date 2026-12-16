/** crash: the event parsing, the cause mapping, the driver note, the grouping, and "no event = no crash". */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { causeAdvice, causeText, crashCause, crashFromEvent, groupCrashes, newDriverFor, pickCrash, suggestVerify, type CrashInfo, type RawCrashEvent } from '../src/shared/crash'
import { i18nFor } from '../src/shared/i18n'
import { emptyApplied, sessionSchema, type SessionRecord } from '../src/shared/sessions'
import { crashFinder, findCrash, parseCrashEvents } from '../src/main/sessions/crash-reader'
import { SESSIONS_MIGRATIONS, SessionsService } from '../src/main/sessions/service'
import type { GameProfile } from '../src/shared/schemas'
import { legacyDefaultData } from './legacy-data'

const t = i18nFor('en').t

/** An Application Error 1000 event as Get-WinEvent gives it (properties as text). */
function appError(exe: string, module: string, at = '2026-12-16T20:14:00.000Z', modulePath = `C:\\x\\${module}`): RawCrashEvent {
  return { id: 1000, provider: 'Application Error', at, props: [exe, '1.0', '65b8e6d7', module, '32.0', '6abc00ea', 'c0000409', '000000000109df65', '8884', '134416986775889680', `C:\\Games\\${exe}`, modulePath, 'f83a69a0', '', ''] }
}
/** A Windows Error Reporting 1001 APPCRASH event (no module path). */
function wer(exe: string, module: string, at = '2026-12-16T20:14:05.000Z'): RawCrashEvent {
  return { id: 1001, provider: 'Windows Error Reporting', at, props: ['123', '5', 'APPCRASH', 'Not available', '0', exe, '1.0', '65b8e6d7', module, '32.0', '6abc00ea', 'C0000005', '0000000000001234'] }
}

function session(id: string, over: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id,
    gameId: 'valorant',
    gameName: 'Valorant',
    exe: 'VALORANT-Win64-Shipping.exe',
    startedAt: '2026-12-16T19:00:00.000Z',
    endedAt: '2026-12-16T20:15:00.000Z',
    durationMs: 75 * 60_000,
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
const crash = (module: string, at = '2026-12-16T20:14:00.000Z', newDriver?: string): CrashInfo => ({ at, module, modulePath: '', code: '0xc0000005', ...(newDriver ? { newDriver } : {}) })

describe('reading the event log', () => {
  it('an Application Error of the game is its crash: module, path, code and time', () => {
    expect(crashFromEvent(appError('Game.exe', 'nvwgf2umx.dll'), 'game.exe')).toEqual({ at: '2026-12-16T20:14:00.000Z', module: 'nvwgf2umx.dll', modulePath: 'C:\\x\\nvwgf2umx.dll', code: '0xc0000409' })
  })

  it('a WER APPCRASH is read too (it has no path); other programs and other events are not', () => {
    expect(crashFromEvent(wer('game.exe', 'ntdll.dll'), 'game.exe')).toMatchObject({ module: 'ntdll.dll', modulePath: '', code: '0xc0000005' })
    expect(crashFromEvent(appError('explorer.exe', 'x.dll'), 'game.exe')).toBeNull()
    expect(crashFromEvent({ id: 1000, provider: 'SomeService', at: '2026-12-16T20:14:00.000Z', props: ['game.exe'] }, 'game.exe')).toBeNull()
    expect(crashFromEvent({ ...wer('game.exe', 'x.dll'), props: ['1', '5', 'AppHangB1', '', '', 'game.exe', '', '', 'x.dll'] }, 'game.exe')).toBeNull()
  })

  it('picks the newest crash; the Application Error of the same crash wins over WER for its path', () => {
    expect(pickCrash([wer('game.exe', 'a.dll'), appError('game.exe', 'a.dll')], 'game.exe')?.modulePath).toBe('C:\\x\\a.dll')
    expect(pickCrash([appError('game.exe', 'old.dll', '2026-12-16T20:10:00.000Z'), appError('game.exe', 'new.dll', '2026-12-16T20:14:00.000Z')], 'game.exe')?.module).toBe('new.dll')
  })

  it('no event = no crash (closed normally, or killed)', () => {
    expect(pickCrash([], 'game.exe')).toBeNull()
    expect(pickCrash([appError('other.exe', 'a.dll')], 'game.exe')).toBeNull()
  })

  it('parses the reader output and refuses a wrong shape', () => {
    expect(parseCrashEvents('')).toEqual([])
    expect(parseCrashEvents('[]')).toEqual([])
    const one = parseCrashEvents(JSON.stringify([{ id: 1000, provider: 'Application Error', at: '2026-12-16T23:14:00.0000000+03:00', props: ['a'] }]))
    expect(one).toEqual([{ id: 1000, provider: 'Application Error', at: '2026-12-16T20:14:00.000Z', props: ['a'] }])
    expect(() => parseCrashEvents('{"id":1}')).toThrow()
    expect(() => parseCrashEvents('[{"id":"x"}]')).toThrow()
  })

  it('asks for the window around the end of the session and reads the game exe from it', async () => {
    let script = ''
    const found = await findCrash(
      (s) => {
        script = s
        return Promise.resolve(JSON.stringify([appError('VALORANT-Win64-Shipping.exe', 'nvwgf2umx.dll')]))
      },
      session('s1'),
      Date.parse('2026-12-16T20:15:02.000Z')
    )
    expect(found?.module).toBe('nvwgf2umx.dll')
    expect(script).toContain("Id = 1000, 1001")
    expect(script).toContain('2026-12-16T20:10:00.000Z') // 5 min before the end
  })

  it('safe mode never reads the log: nothing, or the fixture crash', async () => {
    expect(await crashFinder(true, undefined, () => 0)(session('s1'))).toBeNull()
    expect((await crashFinder(true, 'nvwgf2umx.dll', () => 0)(session('s1')))?.module).toBe('nvwgf2umx.dll')
  })
})

describe('what failed, in plain words', () => {
  it('maps graphics drivers, the game, Windows libraries, anti-cheats, overlays and the rest', () => {
    expect(crashCause('nvwgf2umx.dll', 'g.exe')).toEqual({ kind: 'gpu', vendor: 'NVIDIA' })
    expect(crashCause('nvoglv64.dll', 'g.exe')).toEqual({ kind: 'gpu', vendor: 'NVIDIA' })
    expect(crashCause('atidxx64.dll', 'g.exe')).toEqual({ kind: 'gpu', vendor: 'AMD' })
    expect(crashCause('amdxx64.dll', 'g.exe')).toEqual({ kind: 'gpu', vendor: 'AMD' })
    expect(crashCause('igd10iumd64.dll', 'g.exe')).toEqual({ kind: 'gpu', vendor: 'Intel' })
    expect(crashCause('G.EXE', 'g.exe')).toEqual({ kind: 'game' })
    expect(crashCause('KERNELBASE.dll', 'g.exe')).toEqual({ kind: 'windows' })
    expect(crashCause('EasyAntiCheat_x64.dll', 'g.exe')).toEqual({ kind: 'anticheat', name: 'Easy Anti-Cheat' })
    expect(crashCause('DiscordHook64.dll', 'g.exe')).toEqual({ kind: 'overlay', name: 'Discord' })
    expect(crashCause('mymod.dll', 'g.exe')).toEqual({ kind: 'other', module: 'mymod.dll' })
  })

  it('every cause has a text and one line of advice; a changed driver names the version', () => {
    expect(causeText(t, { kind: 'gpu', vendor: 'NVIDIA' })).toBe('NVIDIA graphics driver')
    expect(causeText(t, { kind: 'windows' })).toContain('often not the real cause')
    expect(causeAdvice(t, { kind: 'gpu', vendor: 'AMD' }, '591.44')).toBe('Try the driver before 591.44.')
    for (const c of [{ kind: 'game' }, { kind: 'windows' }, { kind: 'other', module: 'x.dll' }, { kind: 'anticheat', name: 'BattlEye' }, { kind: 'overlay', name: 'Steam' }] as const) expect(causeAdvice(t, c).length).toBeGreaterThan(10)
  })

  it('the driver changed since the last session that did not crash', () => {
    const clean = (id: string, gpuDriver: string): SessionRecord => session(id, { context: { gpuDriver } })
    expect(newDriverFor([clean('a', '590.12')], '591.44')).toBe('591.44')
    expect(newDriverFor([clean('a', '591.44')], '591.44')).toBeUndefined()
    // a crashed session in between does not count as "crash-free"
    expect(newDriverFor([clean('a', '590.12'), session('b', { context: { gpuDriver: '591.44' }, crash: crash('x.dll') })], '591.44')).toBe('591.44')
    expect(newDriverFor([clean('a', '590.12')], undefined)).toBeUndefined()
    expect(newDriverFor([], '591.44')).toBeUndefined()
  })
})

describe('the Doctor view: grouped by cause', () => {
  const now = Date.parse('2026-12-17T00:00:00.000Z')
  it('groups by cause, counts games, the repeated cause first; old crashes are left out', () => {
    const groups = groupCrashes(
      [
        session('a', { crash: crash('nvwgf2umx.dll', '2026-12-16T20:00:00.000Z', '591.44') }),
        session('b', { crash: crash('nvwgf2umx.dll', '2026-12-15T20:00:00.000Z', '591.44') }),
        session('c', { gameName: 'CS2', exe: 'cs2.exe', crash: crash('nvd3dumx.dll', '2026-12-14T20:00:00.000Z', '591.44') }),
        session('d', { gameName: 'Elden Ring', exe: 'eldenring.exe', crash: crash('eldenring.exe', '2026-12-16T21:00:00.000Z') }),
        session('e', { crash: crash('ntdll.dll', '2026-10-01T20:00:00.000Z') }), // over 30 days ago
        session('f') // no crash
      ],
      now
    )
    expect(groups.map((g) => [g.key, g.count])).toEqual([
      ['gpu:NVIDIA', 3],
      ['game', 1]
    ])
    expect(groups[0]?.games).toEqual([
      { name: 'Valorant', count: 2 },
      { name: 'CS2', count: 1 }
    ])
    expect(groups[0]?.allSinceDriver).toBe('591.44')
    expect(groups[1]?.allSinceDriver).toBeNull()
    expect(groups[1]?.modules).toEqual(['eldenring.exe'])
  })

  it('no crashes, no groups', () => {
    expect(groupCrashes([session('a'), session('b')], now)).toEqual([])
  })
})

describe('the session keeps the crash (sessions.json version 6)', () => {
  let dir: string
  let clock: number
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-crash-'))
    clock = Date.parse('2026-12-16T19:00:00.000Z')
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  function game(): GameProfile {
    const base = legacyDefaultData().games[0]
    if (!base) throw new Error('no default game')
    return { ...base, id: 'valorant', name: 'Valorant', exe: 'valorant.exe' }
  }

  function open(found: CrashInfo | null | Error, crashes: { id: string; first: string | null }[], problems: string[] = []): SessionsService {
    let seq = 0
    return new SessionsService({
      filePath: path.join(dir, 'sessions.json'),
      safeMode: false,
      now: () => clock,
      newId: () => `s-${seq++}`,
      emit: () => undefined,
      chooseExportPath: () => Promise.resolve(null),
      reportProblem: (m) => problems.push(m),
      findCrash: () => (found instanceof Error ? Promise.reject(found) : Promise.resolve(found)),
      onCrash: (rec, first) => crashes.push({ id: rec.id, first })
    })
  }
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  it('a crash is kept on the session and told once', async () => {
    const told: { id: string; first: string | null }[] = []
    const s = open(crash('nvwgf2umx.dll'), told)
    s.gameStarted(game(), emptyApplied())
    clock += 60_000
    s.gameExited(game(), emptyApplied(), [])
    await settle()
    expect(s.snapshot().sessions[0]?.crash?.module).toBe('nvwgf2umx.dll')
    expect(told).toEqual([{ id: 's-0', first: null }])
    const reopened = open(null, [])
    expect(reopened.snapshot().sessions[0]?.crash?.module).toBe('nvwgf2umx.dll') // written to the file
  })

  it('no event = no crash: nothing kept, nothing told', async () => {
    const told: { id: string; first: string | null }[] = []
    const s = open(null, told)
    s.gameStarted(game(), emptyApplied())
    s.gameExited(game(), emptyApplied(), [])
    await settle()
    expect(s.snapshot().sessions[0]?.crash).toBeUndefined()
    expect(told).toEqual([])
  })

  it('a failed read is reported, not turned into "no crash" silently', async () => {
    const problems: string[] = []
    const s = open(new Error('access denied'), [], problems)
    s.gameStarted(game(), emptyApplied())
    s.gameExited(game(), emptyApplied(), [])
    await settle()
    expect(problems).toEqual(['Crash finder: the Windows event log could not be read: access denied'])
  })

  it('the 5 -> 6 step only raises the version; a crash is validated (strict)', () => {
    expect(SESSIONS_MIGRATIONS[5]?.({ version: 5, sessions: [], active: [] })).toEqual({ version: 6, sessions: [], active: [] })
    expect(sessionSchema.safeParse(session('a', { crash: crash('x.dll') })).success).toBe(true)
    expect(sessionSchema.safeParse({ ...session('a'), crash: { ...crash('x.dll'), dump: 'C:\\x.dmp' } }).success).toBe(false)
  })
})

// verify: begin
describe('verify game files: offered after 2+ crashes in the game\'s own files in 30 days', () => {
  const now = Date.parse('2026-12-17T00:00:00.000Z')
  const own = (id: string, at: string, over: Partial<SessionRecord> = {}): SessionRecord => session(id, { gameId: 'elden', gameName: 'Elden Ring', exe: 'eldenring.exe', crash: crash('eldenring.exe', at), ...over })

  it('the second own-files crash of the game within 30 days', () => {
    const a = own('a', '2026-12-16T20:00:00.000Z')
    const b = own('b', '2026-12-01T20:00:00.000Z')
    expect(suggestVerify([a, b], a, now)).toBe(true)
    expect(suggestVerify([a, b], b, now)).toBe(true)
  })

  it('not for one crash, one older than 30 days, another game, or another cause', () => {
    const a = own('a', '2026-12-16T20:00:00.000Z')
    expect(suggestVerify([a], a, now)).toBe(false)
    expect(suggestVerify([a, own('old', '2026-11-01T20:00:00.000Z')], a, now)).toBe(false)
    expect(suggestVerify([a, own('other', '2026-12-10T20:00:00.000Z', { gameId: 'cs2', exe: 'cs2.exe', crash: crash('cs2.exe', '2026-12-10T20:00:00.000Z') })], a, now)).toBe(false)
    const gpu = own('gpu', '2026-12-10T20:00:00.000Z', { crash: crash('nvwgf2umx.dll', '2026-12-10T20:00:00.000Z') })
    expect(suggestVerify([a, gpu], a, now)).toBe(false)
    expect(suggestVerify([a, own('b', '2026-12-10T20:00:00.000Z'), gpu], gpu, now)).toBe(false)
    expect(suggestVerify([a, own('b', '2026-12-10T20:00:00.000Z')], session('none'), now)).toBe(false)
  })
})
// verify: end
