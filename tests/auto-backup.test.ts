/**
 * autobackup: automatic settings backups. The schedule (period, overdue, never during a game, retry
 * after a failure), rotation that never touches anything but its own files, and failures and damaged
 * files that always end in a notice.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AUTO_FILE_PATTERN,
  AUTO_RETRY_MS,
  autoFileName,
  createDefaultAutoBackupFile,
  decide,
  parseAutoFileName,
  periodEnd,
  rotationVictims,
  sortAutoFiles,
  type AutoBackupFile
} from '../src/shared/auto-backup'
import { AutoBackupService } from '../src/main/settings-backup/auto'
import { parseBackup } from '../src/main/settings-backup/format'
import { SettingsBackupService } from '../src/main/settings-backup/service'
import { defaultMicFile } from '../src/shared/mic'
import { createDefaultSessionsFile } from '../src/shared/sessions'
import { legacyDefaultData } from './legacy-data'

const NOW = new Date('2026-12-07T10:00:00Z')
const day = 24 * 60 * 60 * 1000

function file(over: Partial<AutoBackupFile> = {}, settings: Partial<AutoBackupFile['settings']> = {}): AutoBackupFile {
  const d = createDefaultAutoBackupFile()
  return { ...d, ...over, settings: { ...d.settings, ...settings } }
}
const success = (at: Date): AutoBackupFile['lastSuccess'] => ({ at: at.toISOString(), file: autoFileName(at), folder: 'x', bytes: 1 })

describe('schedule', () => {
  it('the defaults: weekly, keep 5, history in, sound files out, the data folder', () => {
    const d = createDefaultAutoBackupFile()
    expect(d.settings).toEqual({ frequency: 'weekly', keep: 5, folder: null, includeHistory: true, includeSoundFiles: false })
  })

  it('never made: runs at once (also at the start)', () => {
    expect(decide(file(), NOW, false, false)).toEqual({ kind: 'run', dueAt: NOW.toISOString(), overdue: false })
  })

  it('at most once per period', () => {
    const f = file({ lastSuccess: success(new Date(NOW.getTime() - 6 * day)) })
    expect(decide(f, NOW, false, false)).toEqual({ kind: 'notDue', dueAt: new Date(NOW.getTime() + day).toISOString() })
    expect(decide(file({ lastSuccess: success(new Date(NOW.getTime() - 2 * 60 * 60 * 1000)) }, { frequency: 'daily' }), NOW, false, false).kind).toBe('notDue')
    expect(decide(file({ lastSuccess: success(new Date(NOW.getTime() - 25 * 60 * 60 * 1000)) }, { frequency: 'daily' }), NOW, false, false).kind).toBe('run')
  })

  it('overdue (the app was not running when it was due): runs at the next look, marked overdue', () => {
    const f = file({ lastSuccess: success(new Date(NOW.getTime() - 30 * day)) })
    expect(decide(f, NOW, false, false)).toMatchObject({ kind: 'run', overdue: true })
  })

  it('never while a game runs', () => {
    const f = file({ lastSuccess: success(new Date(NOW.getTime() - 30 * day)) })
    expect(decide(f, NOW, true, false).kind).toBe('waitGame')
    expect(decide(file(), NOW, true, false).kind).toBe('waitGame')
  })

  it('a game running does not matter when nothing is due', () => {
    expect(decide(file({ lastSuccess: success(NOW) }), NOW, true, false).kind).toBe('notDue')
  })

  it('off is off; a run in progress is not started twice', () => {
    expect(decide(file({}, { frequency: 'off' }), NOW, false, false)).toEqual({ kind: 'off' })
    expect(decide(file(), NOW, false, true)).toEqual({ kind: 'running' })
  })

  it('after a failure it waits AUTO_RETRY_MS before trying again', () => {
    const failedAt = new Date(NOW.getTime() - 60 * 1000)
    const f = file({ lastFailure: { at: failedAt.toISOString(), reason: 'x' } })
    expect(decide(f, NOW, false, false)).toEqual({ kind: 'retryLater', at: new Date(failedAt.getTime() + AUTO_RETRY_MS).toISOString() })
    expect(decide(f, new Date(failedAt.getTime() + AUTO_RETRY_MS), false, false).kind).toBe('run')
  })

  it('a month is a calendar month', () => {
    expect(periodEnd(new Date('2026-01-31T08:00:00Z'), 'monthly').toISOString()).toBe('2026-02-28T08:00:00.000Z')
    expect(periodEnd(new Date('2028-01-31T08:00:00Z'), 'monthly').toISOString()).toBe('2028-02-29T08:00:00.000Z')
    expect(periodEnd(new Date('2026-12-15T08:00:00Z'), 'monthly').toISOString()).toBe('2027-01-15T08:00:00.000Z')
    expect(periodEnd(new Date('2026-12-15T08:00:00Z'), 'weekly').toISOString()).toBe('2026-12-22T08:00:00.000Z')
  })
})

describe('file names and rotation', () => {
  it('names are strict and sortable', () => {
    expect(autoFileName(NOW)).toBe('Vizor-auto-2026-12-07_10-00-00.vizor-backup.json')
    expect(autoFileName(NOW, 2)).toBe('Vizor-auto-2026-12-07_10-00-00-2.vizor-backup.json')
    expect(AUTO_FILE_PATTERN.test(autoFileName(NOW))).toBe(true)
    expect(parseAutoFileName(autoFileName(NOW))?.at.toISOString()).toBe(NOW.toISOString())
  })

  it('other names are never ours', () => {
    for (const name of [
      'Vizor-2026-12-07.vizor-backup.json', // a manual backup
      'before-restore-2026-12-07_10-00-00.vizor-backup.json',
      'Vizor-auto-2026-12-07_10-00-00.vizor-backup.json.bak',
      'Vizor-auto-2026-12-07_10-00-00.vizor-backup.json.123.tmp',
      'vizor-auto-2026-12-07_10-00-00.vizor-backup.json',
      'Vizor-auto-2026-02-31_10-00-00.vizor-backup.json',
      'Vizor-auto-2026-12-07_10-00-00-1.vizor-backup.json',
      'Vizor-auto-2026-12-07_10-00-00 (copy).vizor-backup.json',
      'notes.txt'
    ]) {
      expect(parseAutoFileName(name), name).toBeNull()
    }
  })

  it('the oldest go first; the same second sorts by its counter', () => {
    const a = autoFileName(new Date('2026-01-01T00:00:00Z'))
    const b = autoFileName(new Date('2026-01-01T00:00:00Z'), 2)
    const c = autoFileName(new Date('2026-02-01T00:00:00Z'))
    expect(sortAutoFiles([c, 'x.txt', b, a])).toEqual([a, b, c])
  })

  it('only our own files beyond "keep" are victims, never the protected one', () => {
    const ours = Array.from({ length: 7 }, (_, i) => autoFileName(new Date(Date.UTC(2026, 0, i + 1))))
    const foreign = ['Vizor-2026-01-01.vizor-backup.json', 'before-restore-2026-01-01_00-00-00.vizor-backup.json', 'my notes.txt']
    expect(rotationVictims([...foreign, ...ours], 5, ours[6] as string)).toEqual(ours.slice(0, 2))
    expect(rotationVictims([...foreign, ...ours.slice(0, 3)], 5, 'none')).toEqual([])
    // Even with a clock set back (the new file is the "oldest"), the new one stays.
    expect(rotationVictims(ours.slice(0, 3), 1, ours[0] as string)).toEqual([ours[1]])
  })
})

// ---- the service, on a real data folder ------------------------------------------------------

let base: string
let dataDir: string
let notices: { title: string; body: string }[]
let gameRunning: boolean

const write = (name: string, value: unknown): void => fs.writeFileSync(path.join(dataDir, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2))
const autoDir = (): string => path.join(dataDir, 'backups', 'auto')

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-autobackup-'))
  dataDir = path.join(base, 'data')
  fs.mkdirSync(dataDir)
  write('data.json', legacyDefaultData())
  write('mic.json', defaultMicFile())
  write('sessions.json', createDefaultSessionsFile())
  notices = []
  gameRunning = false
})
afterEach(() => fs.rmSync(base, { recursive: true, force: true }))

function harness(now = NOW): { auto: AutoBackupService; backup: SettingsBackupService } {
  const backup = new SettingsBackupService({
    dataDir,
    appVersion: '2.4.36',
    safeMode: false,
    now: () => now,
    pickSavePath: () => Promise.reject(new Error('no dialog in this test')),
    pickOpenPath: () => Promise.reject(new Error('no dialog in this test')),
    restart: () => undefined,
    log: () => undefined
  })
  const auto = new AutoBackupService({
    dataDir,
    backup,
    now: () => now,
    gameRunning: () => gameRunning,
    notify: (title, body) => void notices.push({ title, body }),
    pickFolder: () => Promise.resolve(null),
    log: () => undefined
  })
  return { auto, backup }
}

describe('a run', () => {
  it('writes the same backup format into backups\\auto, with play history, atomically, and records it', async () => {
    const { auto } = harness()
    const s = await auto.runOnce()
    const names = fs.readdirSync(autoDir())
    expect(names).toEqual([autoFileName(NOW)]) // no temp file left behind
    const b = parseBackup(fs.readFileSync(path.join(autoDir(), names[0] as string), 'utf8'), '2.4.36')
    expect(b.files.map((f) => f.name)).toContain('sessions.json')
    expect(b.areas).toContain('history')
    expect(b.soundFiles).toEqual([])
    expect(s.lastSuccess?.file).toBe(names[0])
    expect(s.lastFailure).toBeNull()
    expect(s.files).toHaveLength(1)
    expect(s.files[0]?.damaged).toEqual([])
    expect(notices).toEqual([])
    expect(auto.doctorCheck().status).toBe('pass')
  })

  it('history can be left out', async () => {
    fs.writeFileSync(path.join(dataDir, 'auto-backup.json'), JSON.stringify(file({}, { includeHistory: false })))
    await harness().auto.runOnce()
    const name = fs.readdirSync(autoDir())[0] as string
    expect(parseBackup(fs.readFileSync(path.join(autoDir(), name), 'utf8'), '2.4.36').files.map((f) => f.name)).not.toContain('sessions.json')
  })

  it('a timer look does nothing while a game runs, and makes the backup once the game is closed', async () => {
    const { auto } = harness()
    gameRunning = true
    expect((await auto.tick()).kind).toBe('waitGame')
    expect(fs.existsSync(autoDir())).toBe(false)
    gameRunning = false
    expect((await auto.tick()).kind).toBe('run')
    expect(fs.readdirSync(autoDir())).toHaveLength(1)
    // Once per period: the next look does nothing.
    expect((await auto.tick()).kind).toBe('notDue')
    expect(fs.readdirSync(autoDir())).toHaveLength(1)
  })

  it('overdue at the start: the first look makes it', async () => {
    fs.writeFileSync(path.join(dataDir, 'auto-backup.json'), JSON.stringify(file({ lastSuccess: success(new Date(NOW.getTime() - 20 * day)) })))
    const d = await harness().auto.tick()
    expect(d).toMatchObject({ kind: 'run', overdue: true })
    expect(fs.readdirSync(autoDir())).toEqual([autoFileName(NOW)])
  })
})

describe('rotation', () => {
  it('keeps the newest N of its own files and never touches anything else in the folder', async () => {
    fs.mkdirSync(autoDir(), { recursive: true })
    const old = Array.from({ length: 6 }, (_, i) => autoFileName(new Date(Date.UTC(2026, 10, i + 1))))
    for (const n of old) fs.writeFileSync(path.join(autoDir(), n), 'an old automatic backup')
    const foreign = [
      'Vizor-2026-11-01.vizor-backup.json',
      'before-restore-2026-11-01_00-00-00.vizor-backup.json',
      'Vizor-auto-2026-10-01_00-00-00.vizor-backup.json.bak',
      'vizor-auto-2026-10-01_00-00-00.vizor-backup.json',
      'my notes.txt'
    ]
    for (const n of foreign) fs.writeFileSync(path.join(autoDir(), n), 'not Vizor’s to delete')
    // A FOLDER with an automatic backup's name is never removed either (and counts as nothing).
    const dirLike = autoFileName(new Date(Date.UTC(2020, 0, 1)))
    fs.mkdirSync(path.join(autoDir(), dirLike))

    await harness().auto.runOnce()
    const left = fs.readdirSync(autoDir()).sort()
    for (const n of foreign) expect(left, n).toContain(n)
    expect(left).toContain(dirLike)
    const ours = left.filter((n) => parseAutoFileName(n) !== null && fs.lstatSync(path.join(autoDir(), n)).isFile())
    expect(ours).toHaveLength(5)
    expect(ours).toContain(autoFileName(NOW))
    expect(ours).not.toContain(old[0])
    expect(ours).not.toContain(old[1])
    expect(notices).toEqual([])
  })

  it('a folder the person picked: the same strict rule (manual backups stay)', async () => {
    const picked = path.join(base, 'OneDrive', 'Vizor')
    fs.mkdirSync(picked, { recursive: true })
    fs.writeFileSync(path.join(picked, 'Vizor-2026-11-01.vizor-backup.json'), 'manual')
    fs.writeFileSync(path.join(picked, 'holiday.jpg'), 'photo')
    fs.writeFileSync(path.join(dataDir, 'auto-backup.json'), JSON.stringify(file({}, { folder: picked, keep: 1 })))
    const { auto } = harness()
    await auto.runOnce()
    const later = harness(new Date(NOW.getTime() + 8 * day)).auto
    await later.runOnce()
    expect(fs.readdirSync(picked).sort()).toEqual(['Vizor-2026-11-01.vizor-backup.json', autoFileName(new Date(NOW.getTime() + 8 * day)), 'holiday.jpg'].sort())
  })
})

describe('failures and damaged files are never silent', () => {
  it('a picked folder that is gone: a notice with the reason, the failure recorded, a Doctor FAIL row', async () => {
    const gone = path.join(base, 'unplugged-drive', 'Vizor')
    fs.writeFileSync(path.join(dataDir, 'auto-backup.json'), JSON.stringify(file({}, { folder: gone })))
    const { auto } = harness()
    const s = await auto.runOnce()
    expect(fs.existsSync(gone)).toBe(false) // never created again by itself
    expect(notices).toHaveLength(1)
    expect(notices[0]?.title).toBe('Automatic backup failed')
    expect(notices[0]?.body).toContain(gone)
    expect(s.lastFailure?.reason).toContain(gone)
    const row = auto.doctorCheck()
    expect(row.status).toBe('fail')
    expect(row.detail).toContain(gone)
    // and the timer waits before trying again (no notice every ten minutes)
    expect((await auto.tick()).kind).toBe('retryLater')
    expect(notices).toHaveLength(1)
  })

  it('backups turned off: the Doctor says so without calling it a problem (it is a choice, not a fault)', () => {
    fs.writeFileSync(path.join(dataDir, 'auto-backup.json'), JSON.stringify(file({}, { frequency: 'off' })))
    const { auto } = harness()
    expect(auto.doctorCheck()).toMatchObject({ status: 'pass', detail: 'Automatic backups are off.' })
  })

  it('a zero-filled sessions.json: the backup is still made, and the notice names the file', async () => {
    write('sessions.json', '\u0000'.repeat(4096))
    const { auto } = harness()
    const s = await auto.runOnce()
    expect(fs.readdirSync(autoDir())).toHaveLength(1)
    expect(s.lastFailure).toBeNull()
    expect(s.lastDamaged.map((d) => d.name)).toEqual(['sessions.json'])
    expect(s.files[0]?.damaged?.map((d) => d.name)).toEqual(['sessions.json'])
    expect(notices).toHaveLength(1)
    expect(notices[0]?.body).toContain('sessions.json')
    expect(notices[0]?.body).toMatch(/zero bytes/)
    expect(auto.doctorCheck()).toMatchObject({ status: 'warn' })
    expect(auto.doctorCheck().detail).toContain('sessions.json')
  })

  it('nothing readable at all: a failure, with a notice', async () => {
    for (const n of ['data.json', 'mic.json', 'sessions.json']) write(n, '\u0000'.repeat(64))
    const s = await harness().auto.runOnce()
    expect(s.lastFailure).not.toBeNull()
    expect(notices).toHaveLength(1)
  })
})

describe('folder and restore', () => {
  it('a picked folder must be a full path, exist, and be a folder', () => {
    const { auto } = harness()
    expect(() => auto.useFolder('relative\\folder')).toThrow(/not a full folder path/)
    expect(() => auto.useFolder(path.join(base, 'missing'))).toThrow(/cannot be opened/)
    fs.writeFileSync(path.join(base, 'a-file'), 'x')
    expect(() => auto.useFolder(path.join(base, 'a-file'))).toThrow(/not a folder/)
    fs.mkdirSync(path.join(base, 'ok'))
    gameRunning = true // keep the retry look from writing a backup in this test
    expect(auto.useFolder(path.join(base, 'ok')).folder).toBe(path.join(base, 'ok'))
    expect(fs.readdirSync(path.join(base, 'ok'))).toEqual([]) // the write check leaves nothing behind
  })

  it('"Restore this one" opens only an automatic backup of the folder, through the usual preview', async () => {
    const { auto, backup } = harness()
    const s = await auto.runOnce()
    const name = s.files[0]?.file as string
    const p = auto.preview(name)
    expect(p.sourcePath).toBe(path.join(autoDir(), name))
    expect(p.areas.map((a) => a.area)).toContain('history')
    // the same apply as a manual backup
    expect(() => backup.apply(p.id, ['settings'])).toThrow(/Nothing to restore/)
    expect(() => auto.preview('..\\data.json')).toThrow(/not an automatic backup/)
    expect(() => auto.preview(`..\\${name}`)).toThrow(/not an automatic backup/)
    expect(() => auto.preview(autoFileName(new Date('2020-01-01T00:00:00Z')))).toThrow(/no longer/)
  })
})
