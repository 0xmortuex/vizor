/**
 * mouseaccel: Windows' "Enhance pointer precision". Runs against an in-memory value and a real change journal in a
 * temporary folder: the pointer setting of this PC is never read or changed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ACCEL_TARGET, MemoryMouseParams, MouseAccelService, accelOn } from '../src/main/mouseaccel/service'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { doctorFix } from '../src/shared/doctor-fixes'

let dir: string
let journal: ChangeJournal
let seq = 0

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-mouseaccel-'))
  seq = 0
  journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => new Date(), newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const service = (backend: MemoryMouseParams): MouseAccelService => new MouseAccelService({ backend, recorder: journal, log: () => undefined })

describe('reading', () => {
  it('is on when the acceleration number is not 0 (MouseSpeed), whatever the thresholds', () => {
    expect(accelOn([6, 10, 1])).toBe(true)
    expect(accelOn([0, 0, 2])).toBe(true)
    expect(accelOn([0, 0, 0])).toBe(false)
    expect(accelOn([6, 10, 0])).toBe(false)
  })

  it('shows a row with the Turn off fix only while it is on', () => {
    const row = service(new MemoryMouseParams([6, 10, 1])).doctorCheck()
    expect(row).toMatchObject({ id: 'mouse-accel', group: 'system', status: 'warn' })
    expect(row && doctorFix(row)).toEqual({ kind: 'mouse-accel', label: 'turnOffAccel' })
    expect(service(new MemoryMouseParams([0, 0, 0])).doctorCheck()).toBeNull()
  })
})

describe('turning it off', () => {
  it('writes 0, 0, 0 after a persistent journal line that keeps the numbers found', () => {
    const backend = new MemoryMouseParams([6, 10, 1])
    service(backend).turnOff()
    expect(backend.params).toEqual([0, 0, 0])
    const [line, ...rest] = journal.entries()
    expect(rest).toEqual([])
    expect(line).toMatchObject({ source: 'mouseaccel', target: ACCEL_TARGET, status: 'persistent', reversible: 'yes', ref: { before: [6, 10, 1] } })
  })

  it('does nothing when it is already off', () => {
    const backend = new MemoryMouseParams([0, 0, 0])
    service(backend).turnOff()
    expect(journal.entries()).toEqual([])
  })

  it('marks the line failed and raises when Windows did not keep it', () => {
    const backend = new MemoryMouseParams([6, 10, 1])
    backend.write = () => undefined // the write "succeeds" but nothing changes
    expect(() => service(backend).turnOff()).toThrow()
    expect(journal.entries()[0]).toMatchObject({ status: 'failed' })
  })

  it('is undone from Doctor › History with exactly the numbers found before', async () => {
    const backend = new MemoryMouseParams([4, 12, 2])
    const svc = service(backend)
    svc.turnOff()
    const restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
    restore.register(svc.owner())
    const id = journal.entries()[0]?.id ?? ''
    const out = await restore.undoOne(id)
    expect(out.result).toBe('restored')
    expect(backend.params).toEqual([4, 12, 2])
    expect(journal.entries()[0]).toMatchObject({ status: 'restored' })
  })
})
