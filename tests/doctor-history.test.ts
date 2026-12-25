import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DoctorLast, DoctorReport } from '../src/shared/doctor'
import { DOCTOR_HISTORY_FILE, DOCTOR_HISTORY_MAX, DoctorHistoryStore } from '../src/main/doctor/history-store'
import { DoctorService, type DoctorReaders } from '../src/main/doctor/service'
import { defaultMicFile } from '../src/shared/mic'
import { legacyDefaultData } from './legacy-data'

let dataDir: string
let file: string

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-doctor-history-'))
  file = path.join(dataDir, DOCTOR_HISTORY_FILE)
})
afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true })
})

function report(counts: DoctorReport['counts'], at = '2026-12-13T10:00:00.000Z'): DoctorReport {
  return { at, appVersion: '9.9.9', safeMode: false, checks: [{ id: 'cable', group: 'audio', title: 'Cable', status: 'warn', detail: 'd', todo: null }], counts, restoreStaged: false }
}

function open(): { store: DoctorHistoryStore; pushed: DoctorLast[]; errors: string[] } {
  const pushed: DoctorLast[] = []
  const errors: string[] = []
  const store = new DoctorHistoryStore(file, (l) => pushed.push(l), (l) => errors.push(l))
  return { store, pushed, errors }
}

describe('DoctorHistoryStore', () => {
  it('no file -> null, and nothing is written', () => {
    expect(open().store.get()).toBeNull()
    expect(fs.existsSync(file)).toBe(false)
  })

  it('save then load round-trips {at, counts}', () => {
    const a = open()
    a.store.record(report({ pass: 20, warn: 2, fail: 1 }))
    const expected = { at: '2026-12-13T10:00:00.000Z', counts: { pass: 20, warn: 2, fail: 1 } }
    expect(a.store.get()).toEqual(expected)
    expect(a.pushed).toEqual([expected])
    const b = open()
    expect(b.store.get()).toEqual(expected)
    expect(b.pushed).toEqual([]) // loading pushes nothing
  })

  it('keeps every scan newest first, finds one by its time, and drops the oldest past the maximum', () => {
    const a = open()
    const at = (i: number): string => new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString()
    for (let i = 0; i < DOCTOR_HISTORY_MAX + 2; i++) a.store.record(report({ pass: i, warn: 0, fail: 0 }, at(i)))
    const b = open()
    const list = b.store.list()
    expect(list).toHaveLength(DOCTOR_HISTORY_MAX)
    expect(list[0]?.at).toBe(at(DOCTOR_HISTORY_MAX + 1)) // newest first
    expect(list.at(-1)?.at).toBe(at(2)) // the two oldest dropped
    expect(b.store.report(at(5))?.counts.pass).toBe(5)
    expect(b.store.report(null)?.at).toBe(at(DOCTOR_HISTORY_MAX + 1))
    expect(b.store.report(at(0))).toBeNull()
    expect(b.store.report(null)?.checks[0]?.status).toBe('warn') // the full report is kept
  })

  it('a scan started in the same millisecond as a kept one replaces it (one row, one lookup)', () => {
    const a = open()
    a.store.record(report({ pass: 1, warn: 0, fail: 0 }))
    a.store.record(report({ pass: 2, warn: 0, fail: 0 })) // same at
    expect(a.store.list()).toHaveLength(1)
    expect(a.store.report(null)?.counts.pass).toBe(2)
  })

  it('a broken file is kept as a .broken copy, logged, and the store starts empty', () => {
    fs.writeFileSync(file, '{ nope')
    const s = open()
    expect(s.store.get()).toBeNull()
    expect(fs.existsSync(file)).toBe(false)
    const copies = fs.readdirSync(dataDir).filter((n) => n.startsWith(`${DOCTOR_HISTORY_FILE}.broken-`))
    const [copy] = copies
    if (copies.length !== 1 || copy === undefined) throw new Error(`expected one .broken copy, got ${copies.length}`)
    expect(fs.readFileSync(path.join(dataDir, copy), 'utf8')).toBe('{ nope')
    expect(s.errors).toHaveLength(1)
    expect(s.errors[0]).toContain(copy)
  })

  it('a file with the wrong shape is handled the same way', () => {
    fs.writeFileSync(file, JSON.stringify({ version: 1, reports: [{ at: 1, counts: { pass: -1 } }] }))
    const s = open()
    expect(s.store.get()).toBeNull()
    expect(s.errors).toHaveLength(1)
  })
})

describe('a Doctor run', () => {
  it('updates the stored value and pushes it', async () => {
    fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(legacyDefaultData(), null, 2))
    fs.writeFileSync(path.join(dataDir, 'mic.json'), JSON.stringify(defaultMicFile(), null, 2))
    const s = open()
    const readers: DoctorReaders = {
      status: () => ({
        helper: { state: 'connected', message: null, elevated: true, presentMon: null },
        hotkeys: { overlay: null, gamma: null, crosshair: null }
      }),
      cableDevices: () => Promise.reject(new Error('powershell timed out')),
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
      freeSpace: () => Promise.resolve({ drive: 'C:', freeBytes: 100 * 1024 ** 3, totalBytes: 500 * 1024 ** 3 })
    }
    const svc = new DoctorService({
      safeMode: false,
      dataDir,
      appVersion: '9.9.9',
      now: () => new Date('2026-10-13T10:00:00Z'),
      readers,
      env: { appName: 'Vizor', electron: '44', node: '24', os: 'Windows_NT 10', arch: 'x64' },
      identity: { userName: 'Fadi', homeDir: 'C:\\Users\\Fadi', computerName: 'FADI-PC' },
      logFiles: [],
      pickSavePath: () => Promise.resolve(null),
      showInFolder: () => undefined,
      log: () => {},
      recordLast: (r) => s.store.record(r)
    })
    const r = await svc.run()
    const expected = { at: r.at, counts: r.counts }
    expect(r.counts.warn).toBeGreaterThan(0) // the failed cable reader
    expect(s.store.get()).toEqual(expected)
    expect(s.pushed).toEqual([expected])
    expect(open().store.get()).toEqual(expected)
    expect(open().store.report(null)).toEqual(r) // the whole report, as the page shows it
  })
})
