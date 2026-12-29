/**
 * dlpause: "Pause downloads while I play". Everything runs against in-memory backends: the real Windows
 * policy, Steam and Epic are never touched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DlPauseService, DLPAUSE_TARGET } from '../src/main/dlpause/service'
import { MemoryDoPolicy, buildDoReadScript, buildDoSetScript, parseDoReadOutput, parseDoSetOutput } from '../src/main/dlpause/policy'
import { fixtureLauncherReader, launcherReader, type LauncherDeps } from '../src/main/dlpause/launchers'
import { sessionHooksWithDlPause } from '../src/main/dlpause/hooks'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'
import { DO_CAP_KBPS, downloadSuggestion, editionMayIgnore, planFor, restoreCommandFor, steamAllowsDuringGameplay, type DoState } from '../src/shared/dlpause'
import type { SlowdownMoment } from '../src/shared/recap-slowdowns'
import type { SessionHooks } from '../src/main/controller'

const ABSENT: DoState = { keyExists: false, kind: 'absent', value: null }
const game = { id: 'g1', name: 'Arc Raiders' }
const other = { id: 'g2', name: 'Valorant' }

let dir: string
let journal: ChangeJournal
let restore: RestoreService
let seq = 0

function service(policy: MemoryDoPolicy, file = path.join(dir, 'dlpause.json')): DlPauseService {
  return new DlPauseService({ filePath: file, safeMode: false, policy, launchers: fixtureLauncherReader(), recorder: journal, now: () => new Date('2026-12-07T10:00:00Z'), log: () => undefined })
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-dlpause-'))
  seq = 0
  journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => new Date(), newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
  restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('pure helpers', () => {
  it('changes only "no limit": absent or 0', () => {
    expect(planFor(ABSENT)).toBe('apply')
    expect(planFor({ keyExists: true, kind: 'absent', value: null })).toBe('apply')
    expect(planFor({ keyExists: true, kind: 'dword', value: 0 })).toBe('apply')
    expect(planFor({ keyExists: true, kind: 'dword', value: 500 })).toBe('already-limited')
    expect(planFor({ keyExists: true, kind: 'other', value: null })).toBe('unknown-type')
  })

  it('puts back exactly: the old number, or no value and the key only when Vizor made it', () => {
    expect(restoreCommandFor({ keyExists: true, kind: 'dword', value: 0 })).toEqual({ value: 0, removeEmptyKey: false })
    expect(restoreCommandFor(ABSENT)).toEqual({ value: null, removeEmptyKey: true })
    expect(restoreCommandFor({ keyExists: true, kind: 'absent', value: null })).toEqual({ value: null, removeEmptyKey: false })
  })

  it('reads Steam\'s "Allow downloads during gameplay" (absent = Steam\'s default, off)', () => {
    expect(steamAllowsDuringGameplay('"InstallConfigStore"\n{\n\t\t\t\t"AllowDownloadsDuringGameplay"\t\t"1"\n}')).toBe(true)
    expect(steamAllowsDuringGameplay('"AllowDownloadsDuringGameplay"\t\t"0"')).toBe(false)
    expect(steamAllowsDuringGameplay('"InstallConfigStore" { }')).toBe(false)
    expect(steamAllowsDuringGameplay('"AllowDownloadsDuringGameplay"\t\t"yes"')).toBeNull()
  })

  it('Home editions get the caveat', () => {
    expect(editionMayIgnore('Core')).toBe(true)
    expect(editionMayIgnore('CoreSingleLanguage')).toBe(true)
    expect(editionMayIgnore('Professional')).toBe(false)
    expect(editionMayIgnore(null)).toBe(false)
  })

  it('suggests the feature after a ping spike on a busy connection, never for an FPS drop', () => {
    const base = { at: null, seconds: 5, value: 200, normal: 40, impact: 3, source: 'lag' as const, incidentId: null, evidence: [] as string[] }
    const ping = (cause: SlowdownMoment['cause']): SlowdownMoment => ({ ...base, kind: 'ping', cause })
    expect(downloadSuggestion([ping({ type: 'kind', kind: 'network', sure: 'probable', confidence: null })])).toBe('busy-network')
    expect(downloadSuggestion([ping({ type: 'none', hints: [] })])).toBe('ping-spike')
    expect(downloadSuggestion([ping({ type: 'program', name: 'x.exe', what: 'cpu', pct: 90, sure: 'dominant', confidence: null })])).toBeNull()
    expect(downloadSuggestion([{ ...base, kind: 'fps-drop', cause: { type: 'kind', kind: 'network', sure: 'probable', confidence: null } }])).toBeNull()
  })
})

describe('the scripts the helper runs', () => {
  it('only the fixed key and value; numbers are checked', () => {
    const set = buildDoSetScript(50, false)
    expect(set).toContain("'SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization'")
    expect(set).toContain("'DOMaxBackgroundDownloadBandwidth'")
    expect(set).toContain('[uint32]50')
    expect(set).toContain('CreateSubKey')
    expect(set).not.toContain('New-Item')
    const del = buildDoSetScript(null, true)
    expect(del).toContain('DeleteValue')
    expect(del).toContain('if ($true -and $empty)')
    expect(buildDoSetScript(null, false)).toContain('if ($false -and $empty)')
    expect(() => buildDoSetScript(-1, false)).toThrow(/not a DWORD/)
    expect(() => buildDoSetScript(4294967296, false)).toThrow(/not a DWORD/)
    expect(() => buildDoSetScript(1.5, false)).toThrow(/not a DWORD/)
    expect(buildDoReadScript()).not.toMatch(/SetValue|DeleteValue|DeleteSubKey|CreateSubKey/)
  })

  it('parses the answers and refuses a malformed one', () => {
    expect(parseDoSetOutput('{"before":{"keyExists":false,"kind":"absent","value":null},"after":{"keyExists":true,"kind":"dword","value":50}}\r\n').after.value).toBe(50)
    expect(parseDoReadOutput('{"state":{"keyExists":true,"kind":"dword","value":0},"edition":"Core"}')).toEqual({ state: { keyExists: true, kind: 'dword', value: 0 }, edition: 'Core' })
    expect(() => parseDoSetOutput('{"before":{"keyExists":false,"kind":"dword","value":null},"after":{"keyExists":true,"kind":"dword","value":50}}')).toThrow()
  })

  it('the helper accepts only the strict command and runs only the built script', async () => {
    expect(helperCommandSchema.safeParse({ type: 'dlpause.doSet', value: 50, removeEmptyKey: false }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'dlpause.doSet', value: null, removeEmptyKey: true }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'dlpause.doSet', value: -1, removeEmptyKey: false }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'dlpause.doSet', value: 50, removeEmptyKey: false, key: 'HKLM\\x' }).success).toBe(false)
    const scripts: string[] = []
    const h = new HelperHandlers({
      doSetRun: async (script) => {
        scripts.push(script)
        return '{"before":{"keyExists":false,"kind":"absent","value":null},"after":{"keyExists":true,"kind":"dword","value":50}}'
      }
    } as ConstructorParameters<typeof HelperHandlers>[0])
    const r = await h.handle({ type: 'dlpause.doSet', value: 50, removeEmptyKey: false })
    expect(r).toEqual({ before: ABSENT, after: { keyExists: true, kind: 'dword', value: 50 } })
    expect(scripts).toEqual([buildDoSetScript(50, false)])
  })
})

describe('the launchers (read only)', () => {
  const deps = (over: Partial<LauncherDeps>): LauncherDeps => ({
    steamPath: async () => 'C:\\Steam',
    readText: async () => '"AllowDownloadsDuringGameplay"\t\t"1"',
    exists: () => true,
    running: async () => new Set(['steam.exe']),
    localAppData: 'C:\\Users\\x\\AppData\\Local',
    programFilesX86: null,
    ...over
  })

  it('reads Steam\'s setting and whether Epic is there', async () => {
    const r = await launcherReader(deps({})).read()
    expect(r.steam).toEqual({ installed: true, running: true, allowsDuringGameplay: true, problem: null })
    expect(r.epic).toEqual({ installed: true, running: false })
  })

  it('a Steam file that cannot be read is said, not hidden', async () => {
    const r = await launcherReader(deps({ readText: async () => Promise.reject(new Error('EBUSY')) })).read()
    expect(r.steam.allowsDuringGameplay).toBeNull()
    expect(r.steam.problem).toBe('EBUSY')
  })

  it('no Steam', async () => {
    const r = await launcherReader(deps({ steamPath: async () => null, exists: () => false, running: async () => new Set() })).read()
    expect(r.steam.installed).toBe(false)
    expect(r.epic.installed).toBe(false)
  })
})

describe('the service', () => {
  it('does nothing while off (the default)', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    expect((await svc.snapshot()).settings.enabled).toBe(false)
    await svc.gameStarted(game)
    expect(policy.sets).toEqual([])
    expect(journal.entries()).toEqual([])
  })

  it('sets the limit at a game start, journal first, and removes value and key at the exit', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    expect(policy.state).toEqual({ keyExists: true, kind: 'dword', value: DO_CAP_KBPS })
    const [entry] = journal.entries()
    expect(entry).toMatchObject({ source: 'dlpause', target: DLPAUSE_TARGET, status: 'applied', before: 'not set (no limit)', after: `${DO_CAP_KBPS} KB/s` })
    expect(svc.active()).toMatchObject({ gameId: 'g1', phase: 'on', before: ABSENT })
    expect(await svc.gameExited(game)).toEqual([])
    expect(policy.state).toEqual(ABSENT)
    expect(policy.sets.at(-1)).toEqual({ value: null, removeEmptyKey: true })
    expect(journal.entries()[0]?.status).toBe('restored')
    expect(svc.active()).toBeNull()
  })

  it('puts back an explicit 0 as 0 and keeps a key that was there', async () => {
    const policy = new MemoryDoPolicy({ keyExists: true, kind: 'dword', value: 0 })
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    await svc.gameExited(game)
    expect(policy.state).toEqual({ keyExists: true, kind: 'dword', value: 0 })
    expect(policy.sets.at(-1)).toEqual({ value: 0, removeEmptyKey: false })
  })

  it('leaves a limit the user (or their organisation) set alone', async () => {
    const mine: DoState = { keyExists: true, kind: 'dword', value: 300 }
    const policy = new MemoryDoPolicy(mine)
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    await svc.gameExited(game)
    expect(policy.sets).toEqual([])
    expect(policy.state).toEqual(mine)
    expect(journal.entries()).toEqual([])
    expect((await svc.snapshot()).log[0]?.event).toBe('already-limited')
  })

  it('leaves a value of another type alone', async () => {
    const policy = new MemoryDoPolicy({ keyExists: true, kind: 'other', value: null })
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    expect(policy.sets).toEqual([])
  })

  it('does nothing when the Windows part is not ticked', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true, windows: false })
    await svc.gameStarted(game)
    expect(policy.sets).toEqual([])
  })

  it('stays on until the LAST running game closes', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    await svc.gameStarted(other)
    expect(policy.sets).toHaveLength(1)
    await svc.gameExited(game)
    expect(policy.state.value).toBe(DO_CAP_KBPS)
    await svc.gameExited(other)
    expect(policy.state).toEqual(ABSENT)
  })

  it('after a crash, the next start puts it back (the record is in dlpause.json)', async () => {
    const policy = new MemoryDoPolicy()
    const first = service(policy)
    await first.setSettings({ enabled: true })
    await first.gameStarted(game)
    // The app stops here without an exit. A new run opens the same file.
    const second = service(policy)
    expect(second.active()).not.toBeNull()
    expect(await second.recoverOnStartup()).toEqual([])
    expect(policy.state).toEqual(ABSENT)
    expect(second.active()).toBeNull()
    expect(journal.entries()[0]).toMatchObject({ status: 'restored', note: 'Put back when Vizor started again.' })
    expect((await second.snapshot()).log[0]?.event).toBe('recovered')
  })

  it('a crash before the helper answered: nothing was changed, the entry is settled', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    // Simulate the state written just before the helper call.
    const jid = journal.begin({ source: 'dlpause', what: 'x', target: DLPAUSE_TARGET, before: 'not set (no limit)', after: '50 KB/s', reversible: 'yes', ref: { before: ABSENT, cap: 50 } })
    fs.writeFileSync(
      path.join(dir, 'dlpause.json'),
      JSON.stringify({ version: 1, settings: { enabled: true, windows: true, steam: true, epic: true }, active: { gameId: 'g1', gameName: 'A', startedAt: 'x', journalId: jid, cap: 50, before: ABSENT, phase: 'applying' }, log: [] })
    )
    const again = service(policy)
    expect(await again.recoverOnStartup()).toEqual([])
    expect(policy.sets).toEqual([])
    expect(journal.find(jid)?.status).toBe('restored')
    expect(again.active()).toBeNull()
  })

  it('a value someone else changed while playing is kept and said', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    policy.state = { keyExists: true, kind: 'dword', value: 999 }
    const problems = await svc.gameExited(game)
    expect(problems[0]).toMatch(/999 KB\/s/)
    expect(policy.state.value).toBe(999)
    expect(journal.entries()[0]).toMatchObject({ status: 'failed', failedAt: 'restore' })
    expect(svc.active()).toBeNull()
  })

  it('a helper failure at the start is raised with a plain reason and recorded as failed', async () => {
    const policy = new MemoryDoPolicy()
    policy.failSet = 'The admin helper is not set up.'
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await expect(svc.gameStarted(game)).rejects.toThrow(/Arc Raiders: The admin helper is not set up/)
    expect(journal.entries()[0]).toMatchObject({ status: 'failed', failedAt: 'apply' })
    expect(svc.active()).toBeNull()
  })

  it('a failed put-back keeps the record, so quitting (or the next start) tries again', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    policy.failSet = 'helper gone'
    const problems = await svc.gameExited(game)
    expect(problems[0]).toMatch(/helper gone/)
    expect(svc.active()).not.toBeNull()
    policy.failSet = null
    expect(await svc.shutdown()).toEqual([])
    expect(policy.state).toEqual(ABSENT)
  })

  it('turning it off while the limit is on puts it back now', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    const snap = await svc.setSettings({ enabled: false })
    expect(snap.active).toBeNull()
    expect(policy.state).toEqual(ABSENT)
  })

  it('Doctor > History can undo it through the owner', async () => {
    const policy = new MemoryDoPolicy()
    const svc = service(policy)
    restore.register(svc.owner())
    await svc.setSettings({ enabled: true })
    await svc.gameStarted(game)
    const id = journal.entries()[0]?.id as string
    const state = await restore.inspect(id)
    expect(state).toMatchObject({ before: 'not set (no limit)', now: '50 KB/s', stillApplied: true })
    const out = await restore.undoOne(id)
    expect(out.result).toBe('restored')
    expect(policy.state).toEqual(ABSENT)
    expect(svc.active()).toBeNull()
    expect(await svc.gameExited(game)).toEqual([])
    expect(policy.sets).toHaveLength(2)
  })

  it('a broken dlpause.json refuses changes and can be reset', async () => {
    const file = path.join(dir, 'dlpause.json')
    fs.writeFileSync(file, '{ nope')
    const svc = service(new MemoryDoPolicy(), file)
    await expect(svc.setSettings({ enabled: true })).rejects.toThrow(/could not be read/)
    const snap = await svc.resetBroken()
    expect(snap.loadError).toBeNull()
    expect(fs.readdirSync(dir).some((f) => f.startsWith('dlpause.json.broken-'))).toBe(true)
  })

  it('a dlpause.json that was only in use at the start: the reset puts back the limit a crash left', async () => {
    const file = path.join(dir, 'dlpause.json')
    const policy = new MemoryDoPolicy()
    const first = service(policy)
    await first.setSettings({ enabled: true })
    await first.gameStarted(game)
    const good = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, '{ nope')
    const again = service(policy, file)
    fs.writeFileSync(file, good)
    expect((await again.resetBroken()).loadError).toBeNull()
    expect(policy.state).toEqual(ABSENT)
  })
})

describe('the session hooks', () => {
  it('call the inner hooks first and report a failure', async () => {
    const calls: string[] = []
    const inner = {
      recoverOnStartup: () => calls.push('recover'),
      gameStarted: () => calls.push('inner start'),
      gameApplied: () => calls.push('applied'),
      gameExited: () => calls.push('inner exit'),
      shutdown: () => calls.push('shutdown')
    } as unknown as SessionHooks
    const reports: string[] = []
    let rejectStart = true
    const hooks = sessionHooksWithDlPause(
      inner,
      {
        gameStarted: async () => {
          calls.push('dl start')
          if (rejectStart) throw new Error('no helper')
        },
        gameExited: async () => {
          calls.push('dl exit')
          return ['left on']
        }
      },
      (m) => reports.push(m)
    )
    const g = { id: 'g1', name: 'A' } as Parameters<SessionHooks['gameStarted']>[0]
    hooks.gameStarted(g, {} as Parameters<SessionHooks['gameStarted']>[1])
    hooks.gameExited(g, {} as Parameters<SessionHooks['gameStarted']>[1], [])
    await new Promise((r) => setTimeout(r, 0))
    rejectStart = false
    expect(calls).toEqual(['inner start', 'dl start', 'inner exit', 'dl exit'])
    expect(reports).toEqual(['no helper', 'left on'])
  })
})
