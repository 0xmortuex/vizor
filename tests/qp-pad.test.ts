/**
 * Quick panel with a game controller: the chord timing (held, let go early, other buttons), the moves while
 * the panel is open (d-pad, stick, repeat, A, B), and the service's polling (none when off, fast with a
 * controller, slow without, a read failure stops it), with a fake controller and fake timers.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buttonNames,
  chordBits,
  createDefaultQpPadFile,
  mergePads,
  PAD_BUTTONS,
  PadInput,
  padDirection,
  padPollMs,
  QP_PAD_FAST_MS,
  QP_PAD_FILE,
  QP_PAD_HOLD_MS,
  QP_PAD_REPEAT_DELAY_MS,
  QP_PAD_REPEAT_MS,
  QP_PAD_SLOW_MS,
  type PadRaw,
  type QpPadSnapshot
} from '../src/shared/qp-pad'
import { FakePadSource, idlePad, QpPadService, type QpPadPanel, type QpPadTimers } from '../src/main/quickpanel/pad-service'
import type { QpNavKey } from '../src/shared/quickpanel'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'
import { FILE_RULES } from '../src/main/settings-backup/plan'

const B = PAD_BUTTONS
const VIEW_MENU = B.view | B.menu
const pad = (buttons: number, over: Partial<PadRaw> = {}): PadRaw => ({ ...idlePad(buttons), ...over })

describe('chord timing', () => {
  it('fires once after the chord is held for the hold time', () => {
    const p = new PadInput(chordBits('view-menu'))
    expect(p.step(pad(VIEW_MENU), 0, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), QP_PAD_HOLD_MS - 1, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), QP_PAD_HOLD_MS, false)).toEqual(['toggle'])
    // Still held: no second toggle.
    expect(p.step(pad(VIEW_MENU), QP_PAD_HOLD_MS * 3, true)).toEqual([])
    // Let go of one button, hold again: fires again after a fresh hold.
    expect(p.step(pad(B.view), QP_PAD_HOLD_MS * 3 + 10, true)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 2000, true)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 2000 + QP_PAD_HOLD_MS, true)).toEqual(['toggle'])
  })

  it('letting go early does nothing and starts the count again', () => {
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(VIEW_MENU), 0, false)
    expect(p.step(pad(VIEW_MENU), 400, false)).toEqual([])
    expect(p.step(pad(0), 450, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 600, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 1000, false)).toEqual([]) // only 400 ms since the new press
    expect(p.step(pad(VIEW_MENU), 1100, false)).toEqual(['toggle'])
  })

  it('one button of the chord alone never fires', () => {
    const p = new PadInput(chordBits('view-menu'))
    for (let ms = 0; ms <= 3000; ms += 16) expect(p.step(pad(B.menu), ms, false)).toEqual([])
  })

  it('another button held with the chord stops it (playing, not asking for the panel)', () => {
    const p = new PadInput(chordBits('view-menu'))
    for (let ms = 0; ms <= 2000; ms += 16) expect(p.step(pad(VIEW_MENU | B.a), ms, false)).toEqual([])
    // The other button is let go: the hold counts from then.
    expect(p.step(pad(VIEW_MENU), 2100, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 2100 + QP_PAD_HOLD_MS - 1, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 2100 + QP_PAD_HOLD_MS, false)).toEqual(['toggle'])
  })

  it('an extra button in the middle of the hold resets it', () => {
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(VIEW_MENU), 0, false)
    p.step(pad(VIEW_MENU | B.lb), 300, false)
    expect(p.step(pad(VIEW_MENU), 350, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 600, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 850, false)).toEqual(['toggle'])
  })

  it('a controller that disappears forgets the hold', () => {
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(VIEW_MENU), 0, false)
    p.step(null, 300, false)
    expect(p.step(pad(VIEW_MENU), 600, false)).toEqual([])
    expect(p.step(pad(VIEW_MENU), 1100, false)).toEqual(['toggle'])
  })

  it('the other chords work, and changing the chord drops a running hold', () => {
    const p = new PadInput(chordBits('l3-r3'))
    p.step(pad(B.l3 | B.r3), 0, false)
    expect(p.step(pad(B.l3 | B.r3), 500, false)).toEqual(['toggle'])
    const q = new PadInput(chordBits('view-menu'))
    q.step(pad(B.lb | B.rb | B.view), 0, false)
    q.setChord(chordBits('lb-rb-view'))
    expect(q.step(pad(B.lb | B.rb | B.view), 500, false)).toEqual([])
    expect(q.step(pad(B.lb | B.rb | B.view), 1000, false)).toEqual(['toggle'])
    expect(q.step(pad(VIEW_MENU), 0, false)).toEqual([])
  })

  it('no chord is a single button or uses A, B, X, Y or the d-pad', () => {
    for (const c of ['view-menu', 'l3-r3', 'lb-rb-view'] as const) {
      const bits = chordBits(c)
      expect(buttonNames(bits).length).toBeGreaterThanOrEqual(2)
      expect(bits & (B.a | B.b | B.x | B.y | B.up | B.down | B.left | B.right)).toBe(0)
    }
  })
})

describe('moving on the open panel', () => {
  it('nothing moves while the panel is closed', () => {
    const p = new PadInput(chordBits('view-menu'))
    expect(p.step(pad(0), 0, false)).toEqual([])
    expect(p.step(pad(B.down), 16, false)).toEqual([])
    expect(p.step(pad(B.a), 32, false)).toEqual([])
    expect(p.step(pad(B.b), 48, false)).toEqual([])
  })

  it('d-pad presses move, A is Enter, B is Escape (a new press each)', () => {
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(0), 0, true)
    expect(p.step(pad(B.right), 16, true)).toEqual(['Right'])
    expect(p.step(pad(B.right), 32, true)).toEqual([])
    expect(p.step(pad(0), 48, true)).toEqual([])
    expect(p.step(pad(B.down), 64, true)).toEqual(['Down'])
    expect(p.step(pad(B.left), 80, true)).toEqual(['Left'])
    expect(p.step(pad(B.up), 96, true)).toEqual(['Up'])
    expect(p.step(pad(B.a), 112, true)).toEqual(['Enter'])
    expect(p.step(pad(B.a), 128, true)).toEqual([])
    expect(p.step(pad(0), 144, true)).toEqual([])
    expect(p.step(pad(B.b), 160, true)).toEqual(['Escape'])
  })

  it('a held direction repeats after a delay', () => {
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(0), 0, true)
    const got: QpNavKey[] = []
    for (let ms = 16; ms <= 16 + QP_PAD_REPEAT_DELAY_MS + 2 * QP_PAD_REPEAT_MS; ms += 4) got.push(...(p.step(pad(B.right), ms, true) as QpNavKey[]))
    expect(got).toEqual(['Right', 'Right', 'Right', 'Right'])
  })

  it('a button already held when the panel opens needs a fresh press', () => {
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(B.a | B.down), 0, false)
    expect(p.step(pad(B.a | B.down), 16, true)).toEqual([])
    expect(p.step(pad(B.a | B.down), 1000, true)).toEqual([]) // no repeat of a direction held from before
    expect(p.step(pad(0), 1016, true)).toEqual([])
    expect(p.step(pad(B.a), 1032, true)).toEqual(['Enter'])
  })

  it('the left stick moves past half way, on its larger axis; Y points up', () => {
    expect(padDirection(pad(0, { lx: 10000, ly: 5000 }))).toBeNull()
    expect(padDirection(pad(0, { lx: 30000, ly: 5000 }))).toBe('Right')
    expect(padDirection(pad(0, { lx: -30000, ly: 5000 }))).toBe('Left')
    expect(padDirection(pad(0, { lx: 1000, ly: 30000 }))).toBe('Up')
    expect(padDirection(pad(0, { lx: 1000, ly: -30000 }))).toBe('Down')
    expect(padDirection(pad(B.left, { ly: 30000 }))).toBe('Left') // the d-pad wins
    const p = new PadInput(chordBits('view-menu'))
    p.step(pad(0), 0, true)
    expect(p.step(pad(0, { ly: -32768 }), 16, true)).toEqual(['Down'])
    expect(p.step(pad(0, { ly: -20000 }), 32, true)).toEqual([])
    expect(p.step(pad(0), 48, true)).toEqual([])
  })

  it('two controllers count as one', () => {
    const m = mergePads(pad(B.view, { lx: 100 }), pad(B.menu, { lx: -30000 }))
    expect(m.buttons).toBe(VIEW_MENU)
    expect(m.lx).toBe(-30000)
  })
})

describe('how often to read', () => {
  it('never when off, fast with a controller, slow without', () => {
    expect(padPollMs(false, true)).toBeNull()
    expect(padPollMs(true, true)).toBe(QP_PAD_FAST_MS)
    expect(padPollMs(true, false)).toBe(QP_PAD_SLOW_MS)
    expect(QP_PAD_FAST_MS).toBeLessThanOrEqual(17)
    expect(QP_PAD_SLOW_MS).toBeGreaterThanOrEqual(250)
  })
})

// ---- the service ------------------------------------------------------------------------------

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

class FakeTimers implements QpPadTimers {
  pending = new Map<number, { fn: () => void; ms: number }>()
  private n = 0
  setTimeout(fn: () => void, ms: number): unknown {
    this.pending.set(++this.n, { fn, ms })
    return this.n
  }
  clearTimeout(h: unknown): void {
    this.pending.delete(h as number)
  }
  /** The delays of the timers waiting now. */
  delays(): number[] {
    return [...this.pending.values()].map((x) => x.ms)
  }
}

function setup(file?: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pad-'))
  dirs.push(dir)
  const filePath = path.join(dir, QP_PAD_FILE)
  if (file) fs.writeFileSync(filePath, JSON.stringify({ ...createDefaultQpPadFile(), ...file }))
  const timers = new FakeTimers()
  const source = new FakePadSource()
  let clock = 0
  const calls: string[] = []
  const errors: string[] = []
  const pushes: QpPadSnapshot[] = []
  const panel: QpPadPanel & { enabled: boolean; open: boolean } = {
    enabled: true,
    open: false,
    isEnabled: () => panel.enabled,
    isOpen: () => panel.open,
    press: () => {
      calls.push('press')
      panel.open = !panel.open
      // As the real service: opening pushes its state, which calls sync() back.
      svc.sync()
    },
    key: (k: QpNavKey) => {
      calls.push(k)
      if (k === 'Escape') panel.open = false
    }
  }
  const svc: QpPadService = new QpPadService({
    filePath,
    safeMode: false,
    source,
    panel,
    push: (s) => pushes.push(s),
    reportError: (m) => errors.push(m),
    timers,
    now: () => clock
  })
  /** Run the one waiting read, moving the clock by its delay. */
  const step = (): number => {
    const entries = [...timers.pending.entries()]
    expect(entries).toHaveLength(1)
    const [id, x] = entries[0] as [number, { fn: () => void; ms: number }]
    timers.pending.delete(id)
    clock += x.ms
    x.fn()
    return x.ms
  }
  /** Read for `ms` of clock time. */
  const runFor = (ms: number): void => {
    const end = clock + ms
    while (clock < end && timers.pending.size > 0) step()
  }
  return { svc, timers, source, panel, calls, errors, pushes, step, runFor, filePath, clock: () => clock }
}

describe('the controller service', () => {
  it('off by default: no timer, nothing read', () => {
    const s = setup()
    s.svc.sync()
    expect(s.timers.pending.size).toBe(0)
    expect(s.source.reads).toEqual([0, 0, 0, 0])
    expect(s.svc.snapshot()).toMatchObject({ polling: 'off', pollMs: null, connected: [] })
  })

  it('on, but the quick panel off: still nothing read', () => {
    const s = setup()
    s.panel.enabled = false
    s.svc.set({ enabled: true })
    expect(s.timers.pending.size).toBe(0)
    expect(s.svc.snapshot().panelOff).toBe(true)
    s.panel.enabled = true
    s.svc.sync()
    expect(s.timers.pending.size).toBe(1)
  })

  it('without a controller it backs off to 4 reads a second, all four slots', () => {
    const s = setup({ enabled: true })
    s.svc.sync()
    s.step()
    expect(s.timers.delays()).toEqual([QP_PAD_SLOW_MS])
    s.runFor(1000)
    expect(s.source.reads.every((n) => n >= 4 && n <= 6)).toBe(true)
    expect(s.svc.snapshot()).toMatchObject({ polling: 'slow', connected: [] })
  })

  it('a controller connects: about 60 reads a second of its slot, the empty slots once a second', () => {
    const s = setup({ enabled: true })
    s.svc.sync()
    s.step()
    s.source.slots[1] = idlePad()
    s.runFor(QP_PAD_SLOW_MS)
    expect(s.svc.snapshot()).toMatchObject({ polling: 'fast', connected: [1], pollMs: QP_PAD_FAST_MS })
    const before = [...s.source.reads]
    s.runFor(1000)
    const delta = s.source.reads.map((n, i) => n - (before[i] ?? 0))
    expect(delta[1]).toBeGreaterThanOrEqual(60)
    expect(delta[0]).toBeLessThanOrEqual(2)
    // It goes away: back to slow.
    s.source.slots[1] = null
    s.runFor(50)
    expect(s.svc.snapshot()).toMatchObject({ polling: 'slow', connected: [] })
    expect(s.timers.delays()).toEqual([QP_PAD_SLOW_MS])
  })

  it('switching it off stops the timer at once', () => {
    const s = setup({ enabled: true })
    s.source.slots[0] = idlePad()
    s.svc.sync()
    s.runFor(100)
    expect(s.timers.pending.size).toBe(1)
    s.svc.set({ enabled: false })
    expect(s.timers.pending.size).toBe(0)
    expect(s.svc.snapshot()).toMatchObject({ polling: 'off', raw: null })
    const reads = [...s.source.reads]
    s.runFor(1000)
    expect(s.source.reads).toEqual(reads)
  })

  it('the quick panel switched off stops the reading on the next sync', () => {
    const s = setup({ enabled: true })
    s.source.slots[0] = idlePad()
    s.svc.sync()
    s.runFor(100)
    s.panel.enabled = false
    s.svc.sync()
    expect(s.timers.pending.size).toBe(0)
  })

  it('the chord opens the panel, the d-pad moves, A runs, B closes; one timer all along', () => {
    const s = setup({ enabled: true })
    s.source.slots[0] = idlePad()
    s.svc.sync()
    s.runFor(100)
    s.source.slots[0] = idlePad(VIEW_MENU)
    s.runFor(QP_PAD_HOLD_MS + 40)
    expect(s.calls).toEqual(['press'])
    expect(s.panel.open).toBe(true)
    expect(s.timers.pending.size).toBe(1) // the sync() from opening did not start a second loop
    s.source.slots[0] = idlePad()
    s.runFor(50)
    s.source.slots[0] = idlePad(B.right)
    s.runFor(50)
    s.source.slots[0] = idlePad(B.a)
    s.runFor(50)
    s.source.slots[0] = idlePad(B.b)
    s.runFor(50)
    expect(s.calls).toEqual(['press', 'Right', 'Enter', 'Escape'])
    expect(s.panel.open).toBe(false)
    expect(s.svc.snapshot().lastEvent?.event).toBe('Escape')
  })

  it('the chord again closes the open panel', () => {
    const s = setup({ enabled: true, chord: 'l3-r3' })
    s.source.slots[2] = idlePad()
    s.svc.sync()
    s.runFor(300)
    s.source.slots[2] = idlePad(B.l3 | B.r3)
    s.runFor(600)
    s.source.slots[2] = idlePad()
    s.runFor(100)
    s.source.slots[2] = idlePad(B.l3 | B.r3)
    s.runFor(600)
    expect(s.calls).toEqual(['press', 'press'])
    expect(s.panel.open).toBe(false)
  })

  it('a read that fails stops the reading, is reported once and shown; a setting change tries again', () => {
    const s = setup({ enabled: true })
    s.source.failWith = 'xinput1_4.dll was not found'
    s.svc.sync()
    s.step()
    expect(s.timers.pending.size).toBe(0)
    expect(s.errors).toHaveLength(1)
    expect(s.errors[0]).toContain('xinput1_4.dll was not found')
    expect(s.svc.snapshot()).toMatchObject({ polling: 'off' })
    expect(s.svc.snapshot().error).toContain('xinput1_4.dll')
    s.svc.sync()
    expect(s.timers.pending.size).toBe(0)
    s.source.failWith = null
    s.svc.set({ chord: 'view-menu' })
    expect(s.svc.snapshot().error).toBeNull()
    expect(s.timers.pending.size).toBe(1)
  })

  it('pushes only changes, not every read', () => {
    const s = setup({ enabled: true })
    s.source.slots[0] = idlePad()
    s.svc.sync()
    s.runFor(300)
    const n = s.pushes.length
    s.runFor(1000)
    expect(s.pushes.length).toBe(n)
    s.source.slots[0] = idlePad(B.x)
    s.runFor(50)
    expect(s.pushes.length).toBe(n + 1)
    expect(s.pushes.at(-1)?.raw?.names).toEqual(['x'])
  })

  it('shutdown stops the reading', () => {
    const s = setup({ enabled: true })
    s.svc.sync()
    s.svc.shutdown()
    expect(s.timers.pending.size).toBe(0)
  })

  it('a broken file refuses changes, reads nothing, and can start fresh', () => {
    const s = setup()
    fs.writeFileSync(s.filePath, '{ nope')
    const t = new FakeTimers()
    const svc = new QpPadService({ filePath: s.filePath, safeMode: false, source: s.source, panel: s.panel, push: () => {}, reportError: () => {}, timers: t, now: () => 0 })
    expect(svc.snapshot().loadError).not.toBeNull()
    expect(() => svc.set({ enabled: true })).toThrow()
    svc.sync()
    expect(t.pending.size).toBe(0)
    expect(svc.resetBroken().loadError).toBeNull()
  })
})

describe('file, doctor, backup and IPC', () => {
  it('quickpanel-pad.json is listed for the doctor and backed up with the settings', () => {
    const spec = dataFileSpec(QP_PAD_FILE)
    if (!spec) throw new Error('quickpanel-pad.json is not listed')
    expect(inspectDataFile(spec, JSON.stringify({ ...createDefaultQpPadFile(), enabled: true }))).toMatchObject({ state: 'ok', summary: ['Switched on', 'Chord: View + Menu'] })
    expect(inspectDataFile(spec, JSON.stringify({ ...createDefaultQpPadFile(), chord: 'a-b' })).state).toBe('invalid')
    expect(FILE_RULES[QP_PAD_FILE]).toMatchObject({ kind: 'area', areas: ['settings'] })
  })

  it('off by default with View + Menu', () => {
    expect(createDefaultQpPadFile()).toEqual({ version: 1, enabled: false, chord: 'view-menu' })
  })

  it('IPC arguments are validated', () => {
    expect(validateIpcArgs('quickpanel:padSet', [{ enabled: true }])).toEqual([{ enabled: true }])
    expect(validateIpcArgs('quickpanel:padSet', [{ chord: 'l3-r3' }])).toEqual([{ chord: 'l3-r3' }])
    expect(() => validateIpcArgs('quickpanel:padSet', [{ chord: 'a' }])).toThrow()
    expect(() => validateIpcArgs('quickpanel:padSet', [{ other: 1 }])).toThrow()
    expect(validateIpcArgs('quickpanel:padGet', [])).toEqual([])
  })
})
