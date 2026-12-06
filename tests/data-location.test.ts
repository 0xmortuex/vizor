import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyDue, dataDirCheck, dataDirLogLine, movedZapretDir, MOVED_MARKER_FILE, prepareDataDir, samePath, type DataMoveFs } from '../src/main/data-location'
import { APP_ID, APP_MODEL_ID, APP_NAME, HELPER_TASK_NAME, LEGACY_APP_ID } from '../src/shared/app'

describe('Vizor identity', () => {
  it('uses Vizor for all new application identities', () => {
    expect([APP_NAME, APP_ID, APP_MODEL_ID, HELPER_TASK_NAME]).toEqual(['Vizor', 'vizor', 'com.fadiraad.vizor', 'Vizor Helper'])
  })
})

describe('the data folder move from %APPDATA%\\game-control-center to %APPDATA%\\vizor (temp folders only)', () => {
  let appData: string
  let current: string
  let legacy: string

  beforeEach(() => {
    appData = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-datamove-'))
    current = path.join(appData, APP_ID)
    legacy = path.join(appData, LEGACY_APP_ID)
  })
  afterEach(() => fs.rmSync(appData, { recursive: true, force: true }))

  const write = (file: string, data: string | Buffer): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
  }
  /** Every file below dir with its bytes, as relative path -> base64. */
  const snapshot = (dir: string): Record<string, string> => {
    const out: Record<string, string> = {}
    const walk = (rel: string): void => {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = path.join(rel, e.name)
        if (e.isDirectory()) walk(r)
        else out[r.split(path.sep).join('/')] = fs.readFileSync(path.join(dir, r)).toString('base64')
      }
    }
    walk('')
    return out
  }
  const oldProfile = (): void => {
    write(path.join(legacy, 'data.json'), '{"version":9,"settings":{"zapretDir":"x"}}\n')
    write(path.join(legacy, 'sessions.json'), '{"version":1,"sessions":[]}\n')
    write(path.join(legacy, 'sounds', 'files', 'airhorn.wav'), Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 256)))
    write(path.join(legacy, 'zapret', 'binaries', 'windows-x86_64', 'winws.exe'), Buffer.from('MZ fake winws'))
    write(path.join(legacy, 'electron', 'Cache', 'data_0'), 'chromium cache')
    write(path.join(legacy, 'helper.log'), 'old log line\n')
    write(path.join(legacy, 'helper.log.1'), 'older log line\n')
    write(path.join(legacy, 'helper-session.json'), '{"pipe":"x","token":"y"}')
  }

  it('fresh install: neither folder has data, the Vizor folder is used and nothing is written', () => {
    expect(copyDue(appData)).toBe(false)
    expect(prepareDataDir(appData)).toEqual({ kind: 'new', dir: current })
    expect(fs.readdirSync(appData)).toEqual([])
  })

  it('old folder only: copied in full, every file identical, the old folder unchanged except for the marker', () => {
    oldProfile()
    const before = snapshot(legacy)
    expect(copyDue(appData)).toBe(true)
    const c = prepareDataDir(appData, fs, () => new Date('2026-12-07T10:00:00Z'))
    expect(c).toMatchObject({ kind: 'copied', dir: current, legacyDir: legacy, files: 4, markerError: null })
    const copied = snapshot(current)
    expect(Object.keys(copied).sort()).toEqual(['data.json', 'sessions.json', 'sounds/files/airhorn.wav', 'zapret/binaries/windows-x86_64/winws.exe'])
    for (const [rel, bytes] of Object.entries(copied)) expect(bytes, rel).toBe(before[rel])
    // nothing in the old folder changed or went away; only the marker was added
    const after = snapshot(legacy)
    expect(Object.keys(after).sort()).toEqual([...Object.keys(before), MOVED_MARKER_FILE].sort())
    for (const [rel, bytes] of Object.entries(before)) expect(after[rel], rel).toBe(bytes)
    expect(JSON.parse(fs.readFileSync(path.join(legacy, MOVED_MARKER_FILE), 'utf8'))).toMatchObject({ copiedTo: current, at: '2026-12-07T10:00:00.000Z', files: 4 })
    expect(fs.existsSync(path.join(current, 'data.json.copying'))).toBe(false)
    expect(dataDirLogLine(c)).toMatch(/copied 4 files .* verified byte for byte; the old folder is kept/)
    expect(dataDirCheck(c)).toMatchObject({ id: 'data-folder', group: 'data', status: 'pass' })
  })

  it('already moved: the Vizor folder has data.json, so it is used and nothing is copied or marked', () => {
    oldProfile()
    write(path.join(current, 'data.json'), '{"version":9}')
    expect(copyDue(appData)).toBe(false)
    expect(prepareDataDir(appData)).toEqual({ kind: 'current', dir: current })
    expect(fs.readdirSync(current)).toEqual(['data.json'])
    expect(fs.existsSync(path.join(legacy, MOVED_MARKER_FILE))).toBe(false)
  })

  it('copy failure: nothing is deleted, the old folder is used, no data.json appears in the Vizor folder, no marker', () => {
    oldProfile()
    const before = snapshot(legacy)
    const failing: DataMoveFs = {
      ...fs,
      copyFileSync: (src, dst) => {
        if (src.endsWith('airhorn.wav')) throw new Error('EBUSY: resource busy or locked')
        fs.copyFileSync(src, dst)
      }
    }
    const c = prepareDataDir(appData, failing)
    expect(c).toEqual({ kind: 'copy-failed', dir: legacy, target: current, error: 'EBUSY: resource busy or locked' })
    expect(fs.existsSync(path.join(current, 'data.json'))).toBe(false)
    expect(snapshot(legacy)).toEqual(before)
    expect(dataDirCheck(c)).toMatchObject({ status: 'warn', detail: expect.stringMatching(/Nothing was deleted/) })
    expect(dataDirLogLine(c)).toMatch(/failed; nothing was deleted/)
    // the next start tries again and succeeds
    expect(copyDue(appData)).toBe(true)
    expect(prepareDataDir(appData)).toMatchObject({ kind: 'copied', files: 4 })
  })

  it('a copy that is not byte-for-byte identical counts as a failure', () => {
    oldProfile()
    const corrupting: DataMoveFs = {
      ...fs,
      copyFileSync: (src, dst) => {
        fs.copyFileSync(src, dst)
        if (src.endsWith('data.json')) fs.appendFileSync(dst, ' ')
      }
    }
    const c = prepareDataDir(appData, corrupting)
    expect(c).toMatchObject({ kind: 'copy-failed', dir: legacy, error: expect.stringMatching(/not identical/) })
    expect(fs.existsSync(path.join(current, 'data.json'))).toBe(false)
    expect(fs.existsSync(path.join(legacy, MOVED_MARKER_FILE))).toBe(false)
  })

  it('the marker prevents a second copy, even when the Vizor data.json is gone later', () => {
    oldProfile()
    expect(prepareDataDir(appData).kind).toBe('copied')
    fs.rmSync(path.join(current, 'data.json'))
    expect(copyDue(appData)).toBe(false)
    const c = prepareDataDir(appData)
    expect(c).toEqual({ kind: 'moved-before', dir: current, legacyDir: legacy })
    expect(fs.existsSync(path.join(current, 'data.json'))).toBe(false)
    expect(dataDirCheck(c)).toMatchObject({ status: 'pass', info: true })
  })

  it('a marker that cannot be written leaves the copy in use and says so', () => {
    oldProfile()
    const noMarker: DataMoveFs = {
      ...fs,
      writeFileSync: () => {
        throw new Error('EPERM: operation not permitted')
      }
    }
    const c = prepareDataDir(appData, noMarker)
    expect(c).toMatchObject({ kind: 'copied', dir: current, markerError: 'EPERM: operation not permitted' })
    expect(dataDirCheck(c)).toMatchObject({ status: 'warn' })
  })

  it('points a Zapret setting at the old folder copy to the new folder copy, and leaves any other folder alone', () => {
    const mine = path.join(current, 'zapret')
    const has = (p: string): boolean => samePath(p, mine)
    expect(movedZapretDir(path.join(legacy, 'zapret'), legacy, current, has)).toBe(mine)
    expect(movedZapretDir(path.join(legacy.toUpperCase(), 'ZAPRET') + path.sep, legacy, current, has)).toBe(mine)
    expect(movedZapretDir('C:\\zapret-v72.10', legacy, current, has)).toBeNull()
    expect(movedZapretDir(path.join(legacy, 'zapret'), legacy, current, () => false)).toBeNull()
    expect(movedZapretDir(path.join(legacy, 'zapret'), legacy, legacy, () => true)).toBeNull()
  })
})
