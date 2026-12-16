/**
 * mousecheck: the report rate and steadiness from report time stamps, and the kept result as a Doctor row.
 * Fakes only: a temp folder for mouse-check.json and a fake controller source.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isSteady, MOUSE_MIN_SAMPLES, mouseRate } from '../src/shared/mousecheck'
import { MouseCheckService } from '../src/main/mousecheck/service'
import { FakePadSource, idlePad } from '../src/main/quickpanel/pad-service'

/** `seconds` of reports every `stepMs`, each stamp rounded down to `clockMs` (Chromium's coarse clock). */
function stamps(stepMs: number, seconds: number, clockMs = 0.001, start = 0): number[] {
  const out: number[] = []
  for (let x = 0; x <= seconds * 1000; x += stepMs) out.push(Math.floor((start + x) / clockMs) * clockMs)
  return out
}

describe('mouseRate', () => {
  it('a 1000 Hz mouse with exact stamps: 1000 Hz, no jitter', () => {
    const r = mouseRate(stamps(1, 2))
    expect(r?.hz).toBe(1000)
    expect(r?.jitterMs).toBe(0)
    expect(r && isSteady(r)).toBe(true)
  })

  it('a 125 Hz mouse', () => {
    expect(mouseRate(stamps(8, 5))?.hz).toBe(125)
  })

  it('pauses in the movement are left out, not counted as slow reports', () => {
    const moving = [...stamps(1, 1), ...stamps(1, 1, 0.001, 1500)] // half a second without movement in between
    const r = mouseRate(moving)
    expect(r?.hz).toBe(1000)
    expect(r?.samples).toBe(2000)
  })

  it('an 8000 Hz mouse on a clock rounded to 0.1 ms still averages to 8000 Hz', () => {
    expect(mouseRate(stamps(0.125, 2, 0.1))?.hz).toBe(8000)
  })

  it('uneven intervals are reported as jitter', () => {
    const t: number[] = [0]
    for (let i = 1; i <= 1000; i++) t.push((t[i - 1] as number) + (i % 2 === 0 ? 0.5 : 1.5)) // mean 1 ms, ±0.5 ms
    const r = mouseRate(t)
    expect(r?.hz).toBe(1000)
    expect(r?.jitterMs).toBe(0.5)
    expect(r && isSteady(r)).toBe(false)
  })

  it('too little movement gives no result', () => {
    expect(mouseRate([])).toBeNull()
    expect(mouseRate(stamps(1, (MOUSE_MIN_SAMPLES - 1) / 1000))).toBeNull()
    expect(mouseRate([5, 5, 5])).toBeNull()
  })
})

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
function service(pads = new FakePadSource()): MouseCheckService {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-mouse-'))
  dirs.push(dir)
  return new MouseCheckService({ filePath: path.join(dir, 'mouse-check.json'), pads, now: () => new Date('2026-12-16T10:00:00.000Z'), log: () => {} })
}

describe('MouseCheckService', () => {
  it('not tested yet is information, not a warning', () => {
    const c = service().doctorCheck()
    expect(c.status).toBe('pass')
    expect(c.info).toBe(true)
  })

  it('warns below 500 Hz and passes from 500 Hz', () => {
    const s = service()
    s.save({ hz: 125, jitterMs: 0.3, samples: 600 })
    expect(s.doctorCheck().status).toBe('warn')
    expect(s.doctorCheck().todo).not.toBeNull()
    s.save({ hz: 500, jitterMs: 0.1, samples: 2400 })
    expect(s.doctorCheck()).toMatchObject({ status: 'pass', todo: null })
    expect(s.state().last).toEqual({ hz: 500, jitterMs: 0.1, samples: 2400, at: '2026-12-16T10:00:00.000Z' })
  })

  it('lists the connected controller slots', () => {
    const pads = new FakePadSource()
    pads.slots[2] = idlePad()
    expect(service(pads).pads()).toEqual([2])
  })

  it('raises when XInput cannot be read', () => {
    const pads = new FakePadSource()
    pads.failWith = 'XInputGetState(0) answered 5'
    expect(() => service(pads).pads()).toThrow('answered 5')
  })
})
