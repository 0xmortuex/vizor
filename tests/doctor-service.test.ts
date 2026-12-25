import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STAGED_DIR, buildBackup, planRestore, stageRestore } from '../src/main/doctor/backup'
import { DoctorService, type DoctorReaders, type DoctorServiceDeps } from '../src/main/doctor/service'
import { defaultMicFile } from '../src/shared/mic'
import { legacyDefaultData } from './legacy-data'

let base: string
let dataDir: string
let out: string

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-doctor-'))
  dataDir = path.join(base, 'data')
  out = path.join(base, 'out')
  fs.mkdirSync(dataDir)
  fs.mkdirSync(out)
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(legacyDefaultData(), null, 2))
  fs.writeFileSync(path.join(dataDir, 'mic.json'), JSON.stringify(defaultMicFile(), null, 2))
})
afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(base, { recursive: true, force: true })
})

function readers(over: Partial<DoctorReaders> = {}): DoctorReaders {
  return {
    status: () => ({
      helper: { state: 'connected', message: null, elevated: true, presentMon: null },
      hotkeys: { overlay: null, gamma: null, crosshair: null }
    }),
    cableDevices: () => Promise.resolve(['CABLE Input (VB-Audio Virtual Cable)', 'CABLE Output (VB-Audio Virtual Cable)']),
    micEngine: () => Promise.resolve({ path: null, source: null, tried: ['x'], sha256: null }),
    zapret: () => Promise.resolve({ settingsDir: 'C:\\z', pointsAtAppCopy: false, imported: false, missingFiles: [], verify: null, goodbyeDpiPids: [] }),
    legacy: () => Promise.resolve({ at: 'x', items: [], problems: [], duplicateWarning: null, deleteCommands: '' }),
    fpsCapture: () => Promise.resolve({ sourceFile: 'C:\\app\\resources\\presentmon\\PresentMon.exe', exists: false, sha256: null, signatureProblem: null }),
    fpsDiag: () => ({
      diagnosis: { stage: 'no-game', headline: 'FPS: waiting for a game from your list to start.', details: [], todo: null },
      log: [],
      test: { allowed: false, reason: 'No game from your list is running. Start the game, then test.' }
    }),
    fpsTest: () => Promise.reject(new Error('no game')),
    powerPlan: () => Promise.resolve({ guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced' }),
    gameMode: () => Promise.resolve(1),
    freeSpace: () => Promise.resolve({ drive: 'C:', freeBytes: 100 * 1024 ** 3, totalBytes: 500 * 1024 ** 3 }),
    ...over
  }
}

interface Harness {
  svc: DoctorService
  saveTo: { value: string | null }
  logs: string[]
  shown: string[]
}

function harness(over: Partial<DoctorServiceDeps> = {}, r: DoctorReaders = readers()): Harness {
  const saveTo = { value: null as string | null }
  const logs: string[] = []
  const shown: string[] = []
  const svc = new DoctorService({
    safeMode: false,
    dataDir,
    appVersion: '9.9.9',
    now: () => new Date('2026-10-13T10:00:00Z'),
    readers: r,
    env: { appName: 'Vizor', electron: '44', node: '24', os: 'Windows_NT 10', arch: 'x64' },
    identity: { userName: 'Fadi', homeDir: 'C:\\Users\\Fadi', computerName: 'FADI-PC' },
    logFiles: [path.join(dataDir, 'helper.log'), path.join(dataDir, 'helper.log.1')],
    pickSavePath: () => Promise.resolve(saveTo.value),
    showInFolder: (file) => shown.push(file),
    log: (l) => logs.push(l),
    ...over
  })
  return { svc, saveTo, logs, shown }
}

describe('run', () => {
  it('reads every file and reports a row for a reader that failed', async () => {
    const h = harness({}, readers({ cableDevices: () => Promise.reject(new Error('powershell timed out')) }))
    const r = await h.svc.run()
    const cable = r.checks.find((c) => c.id === 'cable')
    expect(cable?.status).toBe('warn')
    expect(cable?.detail).toContain('powershell timed out')
    expect(r.checks.find((c) => c.id === 'file-data.json')?.status).toBe('pass')
    expect(r.checks.find((c) => c.id === 'file-sounds.json')?.detail).toMatch(/Not created yet/)
    expect(r.restoreStaged).toBe(false)
  })

  it('a damaged mic.json is a FAIL row, not an exception', async () => {
    fs.writeFileSync(path.join(dataDir, 'mic.json'), '{ nope')
    const r = await harness().svc.run()
    expect(r.checks.find((c) => c.id === 'file-mic.json')?.status).toBe('fail')
  })

  it('does not write anything into the data folder', async () => {
    const before = fs.readdirSync(dataDir).sort()
    await harness().svc.run()
    expect(fs.readdirSync(dataDir).sort()).toEqual(before)
  })
})

// Backing up and restoring moved to the settings backup (tests/settings-backup.test.ts); the Doctor only reports and cancels a staged restore.
describe('staged restore', () => {
  it('the report shows a staged restore and cancelRestore removes it', async () => {
    const mic = JSON.stringify({ ...defaultMicFile(), app: { ...defaultMicFile().app, startMinimised: true } }, null, 2)
    const { envelope } = buildBackup({ files: [{ name: 'mic.json', content: mic }], appVersion: '9.9.9', now: new Date() })
    const current = new Map<string, string | null>([['mic.json', fs.readFileSync(path.join(dataDir, 'mic.json'), 'utf8')]])
    stageRestore(dataDir, envelope, planRestore(envelope, current, 'x', 'p1'), new Date())
    const h = harness()
    expect((await h.svc.run()).restoreStaged).toBe(true)
    h.svc.cancelRestore()
    expect((await h.svc.run()).restoreStaged).toBe(false)
    expect(fs.existsSync(path.join(dataDir, STAGED_DIR))).toBe(false)
  })
})

describe('diagnostics', () => {
  it('writes a masked report with the log tail', async () => {
    fs.writeFileSync(path.join(dataDir, 'helper.log'), ['12:00 helper started', 'C:\\Users\\Fadi\\x opened', `token=${'ab12'.repeat(10)}`].join('\n'))
    const h = harness()
    h.saveTo.value = path.join(out, 'diag.txt')
    const r = await h.svc.writeDiagnostics()
    expect(r?.path).toBe(h.saveTo.value)
    const text = fs.readFileSync(h.saveTo.value, 'utf8')
    expect(text).toContain('App version: 9.9.9')
    expect(text).toContain('helper started')
    expect(text).toContain('%USERPROFILE%\\x opened')
    expect(text).not.toMatch(/Fadi/)
    expect(text).not.toContain('ab12ab12ab12')
    expect(r?.masked).toContain('your profile folder')
    h.svc.showDiagnostics()
    expect(h.shown).toEqual([h.saveTo.value])
    fs.rmSync(h.saveTo.value)
    expect(() => h.svc.showDiagnostics()).toThrow('not where it was saved')
  })

  it('cancelling the dialog writes nothing; a missing log is reported as empty', async () => {
    const h = harness()
    expect(await h.svc.writeDiagnostics()).toBeNull()
    expect(() => h.svc.showDiagnostics()).toThrow('not where it was saved')
    h.saveTo.value = path.join(out, 'd.txt')
    await h.svc.writeDiagnostics()
    expect(fs.readFileSync(h.saveTo.value, 'utf8')).toContain('(empty or not written yet)')
  })
})
