/**
 * mousecheck: the report rate and steadiness from report time stamps, and the kept result as a Doctor row.
 * Fakes only: a temp folder for mouse-check.json and a fake controller source.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isSteady, MOUSE_MIN_SAMPLES, mouseRate, padTest, suggestedDeadzone, type PadResult } from '../src/shared/mousecheck'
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

const pad = (p: Partial<ReturnType<typeof idlePad>>): ReturnType<typeof idlePad> => ({ ...idlePad(), ...p })
/** A stick moved in a full circle, `radius` of full travel. */
const circle = (radius: number): ReturnType<typeof idlePad>[] =>
  Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * 2 * Math.PI
    const x = Math.round(Math.cos(a) * 32767 * radius)
    const y = Math.round(Math.sin(a) * 32767 * radius)
    return pad({ lx: x, ly: y, rx: x, ry: y })
  })

describe('padTest', () => {
  it('a healthy controller: centred, every edge, full triggers', () => {
    const r = padTest([pad({ lx: 300, ly: -200, rx: -100 })], circle(1), [pad({ lt: 255, rt: 255 })])
    expect(r).toEqual({ left: { driftPct: 1, reachPct: 100 }, right: { driftPct: 0, reachPct: 100 }, lt: 100, rt: 100 })
  })

  it('a drifting left stick, a worn right stick and a short right trigger', () => {
    const r = padTest([pad({}), pad({ lx: 2000, ly: 1500 })], [...circle(1).map((p) => ({ ...p, rx: 0, ry: 0 })), ...circle(0.8).map((p) => ({ ...p, lx: 0, ly: 0 }))], [pad({ lt: 128 }), pad({ lt: 255, rt: 237 })])
    expect(r.left.driftPct).toBe(8) // hypot(2000, 1500) = 2500 of 32767
    expect(r.right).toEqual({ driftPct: 0, reachPct: 80 })
    expect([r.lt, r.rt]).toEqual([100, 93])
  })

  it('the full negative int16 counts as 100%, not more', () => {
    expect(padTest([pad({ lx: -32768 })], [pad({ lx: -32768 })], [pad({})]).left.driftPct).toBe(100)
  })

  it('raises when a step has no reading', () => {
    expect(() => padTest([], circle(1), [pad({})])).toThrow('no reading')
  })

  it('suggests the next 5% step above the drift', () => {
    expect([suggestedDeadzone(7), suggestedDeadzone(4), suggestedDeadzone(10), suggestedDeadzone(100)]).toEqual([10, 5, 15, 100])
  })
})

describe('MouseCheckService: the controller test', () => {
  const fine: PadResult = { left: { driftPct: 2, reachPct: 97 }, right: { driftPct: 0, reachPct: 100 }, lt: 100, rt: 99 }

  it('not tested yet is information, not a warning', () => {
    expect(service().padDoctorCheck()).toMatchObject({ status: 'pass', info: true })
  })

  it('passes a healthy controller and warns on drift or a short trigger, not on edges', () => {
    const s = service()
    s.savePad(fine)
    expect(s.padDoctorCheck()).toMatchObject({ status: 'pass', todo: null })
    expect(s.state().pad).toEqual({ ...fine, at: '2026-12-16T10:00:00.000Z' })
    s.savePad({ ...fine, left: { driftPct: 7, reachPct: 50 } })
    expect(s.padDoctorCheck()?.status).toBe('warn')
    expect(s.padDoctorCheck()?.detail).toContain('10%')
    s.savePad({ ...fine, rt: 93 })
    expect(s.padDoctorCheck()?.status).toBe('warn')
    s.savePad({ ...fine, right: { driftPct: 0, reachPct: 50 } })
    expect(s.padDoctorCheck()?.status).toBe('pass')
  })

  it('a version 1 file (mouse test only) is upgraded with no controller test', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-mouse-'))
    dirs.push(dir)
    const file = path.join(dir, 'mouse-check.json')
    const last = { hz: 1000, jitterMs: 0.1, samples: 4000, at: '2026-12-01T10:00:00.000Z' }
    fs.writeFileSync(file, JSON.stringify({ version: 1, last }))
    const s = new MouseCheckService({ filePath: file, pads: new FakePadSource(), now: () => new Date(), log: () => {} })
    expect(s.state()).toEqual({ last, pad: null, loadError: null })
  })

  it('reads a slot, null when unplugged', () => {
    const pads = new FakePadSource()
    pads.slots[1] = pad({ lt: 40 })
    const s = service(pads)
    expect(s.padRead(1)?.lt).toBe(40)
    expect(s.padRead(0)).toBeNull()
  })
})
