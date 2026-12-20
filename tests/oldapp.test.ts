/**
 * Removing the old "Game Control Center" install after the rename (oldapp): the registry key name, reading
 * the uninstall entries and the old task, the checks that keep the settings, the admin helper's
 * legacy.helperTask.delete command (only that one task name) and the removal steps. Everything runs on
 * fakes: no uninstaller, registry or task of this PC is touched.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  LEGACY_APP_MODEL_ID,
  LEGACY_BYPASS_TASK_NAME,
  LEGACY_HELPER_TASK_NAME,
  LEGACY_UNINSTALL_KEY,
  compareVersions,
  dismissedState,
  defaultOldAppFile,
  splitCommandLine,
  type OldAppEntry,
  type OldAppTask
} from '../src/shared/oldapp'
import { HELPER_TASK_NAME } from '../src/shared/app'
import { buildUninstallQueryScript, deleteOldHelperTask, looksLikeOldHelper, parseUninstallEntries, planUninstall, readOldTask, type CommandRunner } from '../src/main/oldapp/detect'
import { OldAppService, type OldAppDeps } from '../src/main/oldapp/service'
import { fixtureOldAppBackend } from '../src/main/oldapp/backends'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'
import { ExecError } from '../src/main/exec'

/** UUID v5 (RFC 4122), as builder-util-runtime computes it. */
function uuidV5(name: string, namespace: string): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex')
  const hash = crypto.createHash('sha1').update(Buffer.concat([ns, Buffer.from(name, 'utf8')])).digest()
  hash[6] = ((hash[6] as number) & 0x0f) | 0x50
  hash[8] = ((hash[8] as number) & 0x3f) | 0x80
  const h = hash.subarray(0, 16).toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const UNINSTALLER = 'C:\\Program Files\\Game Control Center\\Uninstall Game Control Center.exe'

function entry(over: Partial<OldAppEntry> = {}): OldAppEntry {
  return {
    hive: 'HKLM',
    view: '64',
    key: `HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${LEGACY_UNINSTALL_KEY}`,
    displayName: 'Game Control Center 2.4.35',
    displayVersion: '2.4.35',
    publisher: '',
    installLocation: '',
    uninstallString: `"${UNINSTALLER}" /allusers`,
    quietUninstallString: `"${UNINSTALLER}" /allusers /S`,
    ...over
  }
}

const TASK: OldAppTask = {
  name: LEGACY_HELPER_TASK_NAME,
  command: 'C:\\Program Files\\Game Control Center\\Game Control Center.exe',
  arguments: '--admin-helper --data-dir=C:\\x',
  runLevel: 'HighestAvailable',
  looksLikeHelper: true
}

describe('the old app as electron-builder registered it', () => {
  it('the uninstall key is UUID v5 of the old appId in electron-builder\'s namespace', () => {
    const ns = '50e065bc-3134-11e6-9bab-38c9862bdaf3'
    expect(uuidV5(LEGACY_APP_MODEL_ID, ns)).toBe(LEGACY_UNINSTALL_KEY)
    // The same formula gives the key Vizor 2.4.36 registered (read on a real install).
    expect(uuidV5('com.fadiraad.vizor', ns)).toBe('94668aa1-ef15-58e8-a841-e82a2d9174b1')
  })

  it('the old task name is not the current one', () => {
    expect(LEGACY_HELPER_TASK_NAME).toBe('Game Control Center Helper')
    expect(LEGACY_HELPER_TASK_NAME).not.toBe(HELPER_TASK_NAME)
  })

  it('the registry read only reads', () => {
    const script = buildUninstallQueryScript()
    expect(script).toContain(LEGACY_UNINSTALL_KEY)
    expect(script).not.toMatch(/Remove-|Set-Item|New-Item|reg(\.exe)? (add|delete)|Start-Process/i)
  })
})

describe('parsing', () => {
  it('splits an uninstall command line', () => {
    expect(splitCommandLine(`"${UNINSTALLER}" /allusers /S`)).toEqual({ exe: UNINSTALLER, args: ['/allusers', '/S'] })
    expect(splitCommandLine('C:\\x\\u.exe /S')).toEqual({ exe: 'C:\\x\\u.exe', args: ['/S'] })
    expect(splitCommandLine('"C:\\x\\u.exe')).toBeNull()
    expect(splitCommandLine('"C:\\x\\u.exe"/S')).toBeNull()
    expect(splitCommandLine('"C:\\x\\u.exe" "/S"')).toBeNull()
  })

  it('compares versions', () => {
    expect(compareVersions('2.4.35', '2.4.35')).toBe(0)
    expect(compareVersions('2.1.94', '2.4.35')).toBe(-1)
    expect(compareVersions('2.4.36', '2.4.35')).toBe(1)
    expect(compareVersions('2.4', '2.4.0')).toBe(0)
    expect(compareVersions('beta', '2.4.35')).toBeNull()
  })

  it('reads the registry output: an array, a single object, nothing', () => {
    const e = entry()
    expect(parseUninstallEntries(JSON.stringify([e]))).toEqual([e])
    expect(parseUninstallEntries(JSON.stringify(e))).toEqual([e])
    expect(parseUninstallEntries('[]')).toEqual([])
    expect(parseUninstallEntries('')).toEqual([])
    expect(() => parseUninstallEntries('oops')).toThrow(/unexpected registry output/)
    expect(() => parseUninstallEntries(JSON.stringify([{ hive: 'HKCR' }]))).toThrow(/unexpected registry output/)
  })

  it('recognises the old helper task', () => {
    expect(looksLikeOldHelper(TASK.command, TASK.arguments)).toBe(true)
    expect(looksLikeOldHelper('C:\\dist\\win-unpacked\\Game Control Center.exe', '--admin-helper --data-dir=x')).toBe(true)
    expect(looksLikeOldHelper('C:\\Windows\\System32\\cmd.exe', '--admin-helper')).toBe(false)
    expect(looksLikeOldHelper(TASK.command, '--data-dir=x')).toBe(false)
    expect(looksLikeOldHelper(null, null)).toBe(false)
  })
})

describe('planUninstall: the checks that keep the settings', () => {
  const exists = (f: string): boolean => f === UNINSTALLER

  it('uses the exact QuietUninstallString', () => {
    expect(planUninstall(entry(), exists)).toEqual({ ok: true, exe: UNINSTALLER, args: ['/allusers', '/S'], source: 'QuietUninstallString' })
  })

  it('falls back to UninstallString and adds /S', () => {
    expect(planUninstall(entry({ quietUninstallString: '' }), exists)).toEqual({ ok: true, exe: UNINSTALLER, args: ['/allusers', '/S'], source: 'UninstallString' })
  })

  it('refuses a command that would delete the data folder', () => {
    const r = planUninstall(entry({ quietUninstallString: `"${UNINSTALLER}" /allusers /S --delete-app-data` }), exists)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/delete your settings/)
  })

  it('refuses versions newer than the last one checked, and non-versions', () => {
    const newer = planUninstall(entry({ displayVersion: '2.4.36' }), exists)
    expect(newer.ok).toBe(false)
    if (!newer.ok) expect(newer.reason).toMatch(/newer than 2\.4\.35/)
    expect(planUninstall(entry({ displayVersion: '' }), exists).ok).toBe(false)
    expect(planUninstall(entry({ displayVersion: '2.1.94' }), exists).ok).toBe(true)
  })

  it('refuses any other program, unknown options, a missing file or no command', () => {
    expect(planUninstall(entry({ quietUninstallString: '"C:\\Windows\\System32\\cmd.exe" /S' }), () => true).ok).toBe(false)
    expect(planUninstall(entry({ quietUninstallString: 'Uninstall Game Control Center.exe /S' }), () => true).ok).toBe(false) // not a full path
    expect(planUninstall(entry({ quietUninstallString: `"${UNINSTALLER}" /S /D=C:\\` }), exists).ok).toBe(false)
    expect(planUninstall(entry(), () => false).ok).toBe(false)
    expect(planUninstall(entry({ quietUninstallString: '', uninstallString: '' }), exists).ok).toBe(false)
    expect(planUninstall(entry({ installLocation: 'C:\\Elsewhere' }), exists).ok).toBe(false)
    expect(planUninstall(entry({ installLocation: 'C:\\Program Files\\Game Control Center\\' }), exists).ok).toBe(true)
  })
})

/** A fake schtasks: records every call; `present` says whether the old helper task is registered, `bypass` the sign-in one. */
function fakeSchtasks(state: { present: boolean; bypass?: boolean; deleteWorks?: boolean; xml?: string }): { run: CommandRunner; calls: string[][] } {
  const calls: string[][] = []
  const run: CommandRunner = (file, args) => {
    calls.push([file, ...args])
    if (file !== 'schtasks.exe') return Promise.reject(new Error(`unexpected program ${file}`))
    const isBypass = args[2] === LEGACY_BYPASS_TASK_NAME
    if (args[0] === '/query') {
      if (!(isBypass ? state.bypass : state.present)) return Promise.reject(new ExecError('not found', 1, '', 'ERROR: The system cannot find the file specified.'))
      return Promise.resolve({ stdout: state.xml ?? 'TaskName ...', stderr: '' })
    }
    if (args[0] === '/delete') {
      if (state.deleteWorks !== false) state[isBypass ? 'bypass' : 'present'] = false
      return Promise.resolve({ stdout: 'SUCCESS', stderr: '' })
    }
    return Promise.reject(new Error(`unexpected schtasks ${args.join(' ')}`))
  }
  return { run, calls }
}

describe('the old helper task', () => {
  it('reads what it runs, or null when it is not registered', async () => {
    const xml =
      '<Task><Principals><Principal><RunLevel>HighestAvailable</RunLevel></Principal></Principals><Actions><Exec><Command>C:\\a\\Game Control Center.exe</Command><Arguments>--admin-helper --data-dir=C:\\d</Arguments></Exec></Actions></Task>'
    const { run, calls } = fakeSchtasks({ present: true, xml })
    expect(await readOldTask(run)).toEqual({ name: LEGACY_HELPER_TASK_NAME, command: 'C:\\a\\Game Control Center.exe', arguments: '--admin-helper --data-dir=C:\\d', runLevel: 'HighestAvailable', looksLikeHelper: true })
    expect(calls).toEqual([
      ['schtasks.exe', '/query', '/tn', LEGACY_HELPER_TASK_NAME, '/xml'],
      ['schtasks.exe', '/query', '/tn', LEGACY_BYPASS_TASK_NAME, '/xml']
    ])
    expect(await readOldTask(fakeSchtasks({ present: false }).run)).toBeNull()
    expect((await readOldTask(fakeSchtasks({ present: false, bypass: true, xml }).run))?.name).toBe(LEGACY_BYPASS_TASK_NAME)
  })

  it('deletes only the two old task names and checks they are gone', async () => {
    const lines: string[] = []
    const { run, calls } = fakeSchtasks({ present: true, bypass: true })
    expect(await deleteOldHelperTask(run, (l) => lines.push(l))).toEqual({ removed: true })
    expect(calls).toEqual([
      ['schtasks.exe', '/query', '/tn', LEGACY_HELPER_TASK_NAME],
      ['schtasks.exe', '/delete', '/tn', LEGACY_HELPER_TASK_NAME, '/f'],
      ['schtasks.exe', '/query', '/tn', LEGACY_HELPER_TASK_NAME],
      ['schtasks.exe', '/query', '/tn', LEGACY_BYPASS_TASK_NAME],
      ['schtasks.exe', '/delete', '/tn', LEGACY_BYPASS_TASK_NAME, '/f'],
      ['schtasks.exe', '/query', '/tn', LEGACY_BYPASS_TASK_NAME]
    ])
    expect(calls.flat()).not.toContain(HELPER_TASK_NAME)
  })

  it('reports nothing to delete, and raises when the task survives', async () => {
    expect(await deleteOldHelperTask(fakeSchtasks({ present: false }).run, () => undefined)).toEqual({ removed: false })
    await expect(deleteOldHelperTask(fakeSchtasks({ present: true, deleteWorks: false }).run, () => undefined)).rejects.toThrow(/still registered/)
  })

  it('the admin helper accepts the command with no fields only, and runs it', async () => {
    expect(helperCommandSchema.safeParse({ type: 'legacy.helperTask.delete' }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'legacy.helperTask.delete', taskName: 'Vizor Helper' }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'legacy.helperTask.delete', name: 'x' }).success).toBe(false)
    const { run, calls } = fakeSchtasks({ present: true })
    const h = new HelperHandlers({ zapretDir: null, zapretPin: null, elevated: true, emit: () => undefined, oldTaskRun: run })
    expect(await h.handle({ type: 'legacy.helperTask.delete' })).toEqual({ removed: true })
    expect(calls.every((c) => c[0] === 'schtasks.exe' && (c.includes(LEGACY_HELPER_TASK_NAME) || c.includes(LEGACY_BYPASS_TASK_NAME)))).toBe(true)
  })
})

describe('OldAppService', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  })

  interface World {
    entries: OldAppEntry[]
    task: OldAppTask | null
    pids: number[]
    files: Set<string>
    uninstallCode: number | null
    uninstallRemoves: boolean
    uninstallRuns: { exe: string; args: readonly string[] }[]
    taskDeletes: number
    deleteFails: string | null
    /** The entry disappears only at this many registry reads after the uninstaller returned (NSIS finishes in the background). */
    goneAfterReads: number | null
    uninstallDeletesData: boolean
  }

  function setup(over: Partial<World> = {}, depsOver: Partial<OldAppDeps> = {}): { svc: OldAppService; w: World; file: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oldapp-'))
    dirs.push(dir)
    const legacy = path.join(dir, 'game-control-center')
    const w: World = {
      entries: [entry()],
      task: { ...TASK },
      pids: [],
      files: new Set([UNINSTALLER, path.join(legacy, 'data.json')]),
      uninstallCode: 0,
      uninstallRemoves: true,
      uninstallRuns: [],
      taskDeletes: 0,
      deleteFails: null,
      goneAfterReads: null,
      uninstallDeletesData: false,
      ...over
    }
    let readsLeft: number | null = null
    let clock = 0
    const file = path.join(dir, 'oldapp.json')
    const svc = new OldAppService({
      filePath: file,
      currentVersion: '2.4.36',
      legacyDataDir: legacy,
      readEntries: () => {
        if (readsLeft !== null && --readsLeft <= 0) {
          w.entries = []
          readsLeft = null
        }
        return Promise.resolve(w.entries)
      },
      readTask: () => Promise.resolve(w.task),
      runningPids: () => Promise.resolve(w.pids),
      exists: (f) => w.files.has(f),
      runUninstaller: (exe, args) => {
        w.uninstallRuns.push({ exe, args })
        if (w.goneAfterReads !== null) readsLeft = w.goneAfterReads
        if (w.uninstallDeletesData) w.files.delete(path.join(legacy, 'data.json'))
        if (w.uninstallRemoves) {
          w.entries = []
          w.files.delete(UNINSTALLER)
        }
        return Promise.resolve(w.uninstallCode)
      },
      deleteTask: () => {
        w.taskDeletes++
        if (w.deleteFails) return Promise.reject(new Error(w.deleteFails))
        const removed = w.task !== null
        w.task = null
        return Promise.resolve({ removed })
      },
      sleep: (ms) => {
        clock += ms
        return Promise.resolve()
      },
      now: () => new Date(Date.UTC(2026, 0, 1) + clock),
      log: () => undefined,
      pollMs: 1000,
      ...depsOver
    })
    return { svc, w, file }
  }

  it('shows the card when the old app or its task is found', async () => {
    expect((await setup().svc.status()).show).toBe(true)
    expect((await setup({ entries: [] }).svc.status()).show).toBe(true)
    const none = await setup({ entries: [], task: null }).svc.status()
    expect(none.found).toBe(false)
    expect(none.show).toBe(false)
  })

  it('a read that fails is said in words, not hidden', async () => {
    const { svc } = setup({}, { readEntries: () => Promise.reject(new Error('access denied')) })
    const s = await svc.status()
    expect(s.registryError).toMatch(/access denied/)
    expect(s.found).toBe(true) // the task was still read
  })

  it('"Not now" hides it until the next version, "Don\'t ask again" for good', async () => {
    const { svc, file } = setup()
    await svc.status()
    expect(svc.dismiss('version').show).toBe(false)
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ version: 1, hiddenForVersion: '2.4.36', neverAsk: false })
    expect(dismissedState({ ...defaultOldAppFile(), hiddenForVersion: '2.4.36' }, '2.4.37')).toBe('none')
    expect(svc.dismiss('never').dismissed).toBe('never')
    expect(dismissedState({ ...defaultOldAppFile(), neverAsk: true }, '9.9.9')).toBe('never')
  })

  it('removes both and verifies, keeping the settings', async () => {
    const { svc, w } = setup()
    const s = await svc.remove()
    expect(w.uninstallRuns).toEqual([{ exe: UNINSTALLER, args: ['/allusers', '/S'] }])
    expect(w.taskDeletes).toBe(1)
    expect(s.lastRun?.ok).toBe(true)
    expect(s.lastRun?.steps.map((x) => [x.id, x.state])).toEqual([
      ['running', 'ok'],
      ['safety', 'ok'],
      ['uninstall', 'ok'],
      ['task', 'ok'],
      ['verify', 'ok'],
      ['data', 'ok']
    ])
    expect(s.found).toBe(false)
    expect(s.show).toBe(false)
    expect(s.lastRun?.log.join('\n')).toContain('/allusers /S')
  })

  it('refuses while the old app runs, and changes nothing', async () => {
    const { svc, w } = setup({ pids: [4242] })
    const s = await svc.remove()
    expect(s.lastRun?.ok).toBe(false)
    expect(s.lastRun?.steps).toEqual([{ id: 'running', state: 'failed', text: expect.stringMatching(/running.*4242/) }])
    expect(w.uninstallRuns).toEqual([])
    expect(w.taskDeletes).toBe(0)
  })

  it('refuses an uninstall command that would delete the settings, and changes nothing', async () => {
    const { svc, w } = setup({ entries: [entry({ quietUninstallString: `"${UNINSTALLER}" /S --delete-app-data` })] })
    const s = await svc.remove()
    expect(s.lastRun?.steps.at(-1)).toMatchObject({ id: 'safety', state: 'failed' })
    expect(w.uninstallRuns).toEqual([])
    expect(w.taskDeletes).toBe(0)
  })

  it('refuses a task that does not run the old helper', async () => {
    const { svc, w } = setup({ task: { ...TASK, command: 'C:\\Windows\\System32\\cmd.exe', looksLikeHelper: false } })
    const s = await svc.remove()
    expect(s.lastRun?.steps.at(-1)).toMatchObject({ id: 'safety', state: 'failed' })
    expect(w.uninstallRuns).toEqual([])
    expect(w.taskDeletes).toBe(0)
  })

  it('a declined Windows prompt: stops after a short wait, the task is left alone', async () => {
    const { svc, w } = setup({ uninstallCode: 1223, uninstallRemoves: false }, { failedExitWaitMs: 5000 })
    const s = await svc.remove()
    expect(s.lastRun?.steps.at(-1)).toMatchObject({ id: 'uninstall', state: 'failed', text: expect.stringMatching(/1223/) })
    expect(w.taskDeletes).toBe(0)
  })

  it('waits for the entry to go (the NSIS uninstaller returns before it is done)', async () => {
    const { svc, w } = setup({ uninstallRemoves: false, goneAfterReads: 4 })
    const s = await svc.remove()
    expect(s.lastRun?.steps.find((x) => x.id === 'uninstall')?.state).toBe('ok')
    expect(s.lastRun?.ok).toBe(true)
    expect(w.taskDeletes).toBe(1)
  })

  it('times out when the old app is still installed', async () => {
    const { svc } = setup({ uninstallRemoves: false }, { uninstallWaitMs: 10_000 })
    const s = await svc.remove()
    expect(s.lastRun?.steps.at(-1)).toMatchObject({ id: 'uninstall', state: 'failed', text: expect.stringMatching(/still installed/) })
  })

  it('task only: no uninstaller, the task goes through the helper', async () => {
    const { svc, w } = setup({ entries: [] })
    const s = await svc.remove()
    expect(w.uninstallRuns).toEqual([])
    expect(s.lastRun?.steps.map((x) => [x.id, x.state])).toEqual([
      ['running', 'ok'],
      ['safety', 'ok'],
      ['uninstall', 'skipped'],
      ['task', 'ok'],
      ['verify', 'ok'],
      ['data', 'ok']
    ])
  })

  it('a helper that cannot delete the task is reported in words', async () => {
    const { svc } = setup({ entries: [], deleteFails: 'the admin helper is not set up' })
    const s = await svc.remove()
    expect(s.lastRun?.steps.at(-1)).toMatchObject({ id: 'task', state: 'failed', text: expect.stringMatching(/not set up/) })
  })

  it('a settings file gone after the uninstall is a failed step', async () => {
    const { svc } = setup({ uninstallDeletesData: true })
    const s = await svc.remove()
    expect(s.lastRun?.steps.at(-1)).toMatchObject({ id: 'data', state: 'failed' })
    expect(s.lastRun?.ok).toBe(false)
  })

  it('safe-mode fixture: changes nothing real and ends with everything removed', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oldapp-fx-'))
    dirs.push(dir)
    const svc = new OldAppService({
      filePath: path.join(dir, 'oldapp.json'),
      currentVersion: '2.4.36',
      legacyDataDir: path.join(dir, 'game-control-center'),
      ...fixtureOldAppBackend('1', () => undefined),
      sleep: () => Promise.resolve(),
      now: () => new Date(),
      log: () => undefined
    })
    expect((await svc.status()).show).toBe(true)
    expect((await svc.remove()).lastRun?.ok).toBe(true)
    expect((await fixtureOldAppBackend('running', () => undefined).runningPids()).length).toBe(1)
    expect((await fixtureOldAppBackend(null, () => undefined).readEntries()).length).toBe(0)
  })
})
