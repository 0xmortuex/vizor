import { describe, expect, it } from 'vitest'
import { ADS_START, AdsHideWatcher, adsStep, FakeAdsButtonSource, type AdsState } from '../src/main/crosshair/ads-hide'
import { adsHideSchema, crosshairSettingsSchema, DEFAULT_ADS_HIDE, DEFAULT_CROSSHAIR_SETTINGS, type AdsHideSettings } from '../src/shared/crosshair-schema'
import type { Scheduler } from '../src/main/processes/watcher'

/** Feed a list of [down, time] reads through the machine and return `hidden` after each one. */
function run(cfg: Pick<AdsHideSettings, 'mode' | 'delayMs'>, reads: [boolean, number][], start: AdsState = { ...ADS_START, wasDown: false }): boolean[] {
  let s = start
  return reads.map(([down, now]) => {
    s = adsStep(s, down, now, cfg)
    return s.hidden
  })
}

describe('adshide state machine: hold', () => {
  const hold = { mode: 'hold' as const, delayMs: 0 }
  it('hides while held and shows on release', () => {
    expect(run(hold, [[false, 0], [true, 8], [true, 16], [false, 24], [false, 32]])).toEqual([false, true, true, false, false])
  })
  it('waits for the delay before hiding', () => {
    const cfg = { mode: 'hold' as const, delayMs: 100 }
    expect(run(cfg, [[true, 0], [true, 50], [true, 99], [true, 100], [true, 200]])).toEqual([false, false, false, true, true])
  })
  it('a click shorter than the delay never hides', () => {
    const cfg = { mode: 'hold' as const, delayMs: 100 }
    expect(run(cfg, [[true, 0], [true, 60], [false, 90], [true, 150], [true, 240], [true, 250]])).toEqual([false, false, false, false, false, true])
  })
  it('a button already held when watching starts hides (hold means held)', () => {
    expect(run(hold, [[true, 0]], ADS_START)).toEqual([true])
  })
})

describe('adshide state machine: toggle', () => {
  const tog = { mode: 'toggle' as const, delayMs: 0 }
  it('a click hides, the next click shows', () => {
    expect(run(tog, [[true, 0], [false, 8], [false, 16], [true, 24], [false, 32], [true, 40]])).toEqual([true, true, true, false, false, true])
  })
  it('holding the button is one click', () => {
    expect(run(tog, [[true, 0], [true, 8], [true, 16], [true, 24]])).toEqual([true, true, true, true])
  })
  it('a button already held when watching starts is not a click', () => {
    expect(run(tog, [[true, 0], [true, 8], [false, 16], [true, 24]], ADS_START)).toEqual([false, false, false, true])
  })
  it('the delay counts from the click, also after the button is let go', () => {
    const cfg = { mode: 'toggle' as const, delayMs: 100 }
    expect(run(cfg, [[true, 0], [false, 30], [false, 99], [false, 100]])).toEqual([false, false, false, true])
  })
  it('a second click during the delay cancels the hide', () => {
    const cfg = { mode: 'toggle' as const, delayMs: 100 }
    expect(run(cfg, [[true, 0], [false, 30], [true, 60], [false, 80], [false, 300]])).toEqual([false, false, false, false, false])
  })
  it('showing again is instant even with a delay', () => {
    const cfg = { mode: 'toggle' as const, delayMs: 300 }
    expect(run(cfg, [[true, 0], [false, 10], [false, 300], [true, 400]])).toEqual([false, false, true, false])
  })
})

describe('adshide settings', () => {
  it('is optional and off by default, so older files load', () => {
    expect(crosshairSettingsSchema.parse(DEFAULT_CROSSHAIR_SETTINGS)).toEqual(DEFAULT_CROSSHAIR_SETTINGS)
    expect(DEFAULT_ADS_HIDE).toEqual({ enabled: false, button: 'right', mode: 'hold', delayMs: 0 })
    expect(crosshairSettingsSchema.parse({ ...DEFAULT_CROSSHAIR_SETTINGS, adsHide: { ...DEFAULT_ADS_HIDE, enabled: true, button: 'x2' } }).adsHide?.button).toBe('x2')
  })
  it('refuses a delay outside 0 to 300 ms, a fraction, or an unknown button', () => {
    expect(adsHideSchema.safeParse({ ...DEFAULT_ADS_HIDE, delayMs: 301 }).success).toBe(false)
    expect(adsHideSchema.safeParse({ ...DEFAULT_ADS_HIDE, delayMs: -1 }).success).toBe(false)
    expect(adsHideSchema.safeParse({ ...DEFAULT_ADS_HIDE, delayMs: 2.5 }).success).toBe(false)
    expect(adsHideSchema.safeParse({ ...DEFAULT_ADS_HIDE, button: 'left' }).success).toBe(false)
    expect(adsHideSchema.safeParse({ ...DEFAULT_ADS_HIDE, delayMs: 300 }).success).toBe(true)
  })
})

function setup() {
  const source = new FakeAdsButtonSource()
  const intervals = new Map<number, { fn: () => void; ms: number }>()
  let next = 1
  const scheduler: Scheduler = {
    setInterval: (fn, ms) => {
      const id = next++
      intervals.set(id, { fn, ms })
      return id
    },
    clearInterval: (h) => void intervals.delete(h as number)
  }
  let now = 0
  const opacity: boolean[] = []
  const errors: string[] = []
  const w = new AdsHideWatcher({ source, scheduler, now: () => now, setHidden: (h) => void opacity.push(h), reportError: (m) => void errors.push(m) })
  const tick = (advance = 8): void => {
    now += advance
    for (const i of [...intervals.values()]) i.fn()
  }
  return { w, source, intervals, opacity, errors, tick }
}

const ON: AdsHideSettings = { ...DEFAULT_ADS_HIDE, enabled: true }

describe('adshide polling', () => {
  it('polls only while the crosshair is visible and the option is on, at about 120 Hz', () => {
    const f = setup()
    f.w.sync(undefined, true)
    expect(f.w.polling).toBe(false)
    f.w.sync(DEFAULT_ADS_HIDE, true)
    expect(f.w.polling).toBe(false)
    f.w.sync(ON, false)
    expect(f.w.polling).toBe(false)
    expect(f.source.reads).toBe(0)
    f.w.sync(ON, true)
    expect(f.w.polling).toBe(true)
    expect([...f.intervals.values()].map((i) => i.ms)).toEqual([8])
    f.w.sync(ON, true) // the same settings again: still one poll
    expect(f.intervals.size).toBe(1)
  })

  it('hides and shows through setHidden, only on a change', () => {
    const f = setup()
    f.w.sync(ON, true)
    f.tick()
    f.source.press('right')
    f.tick()
    f.tick()
    expect(f.w.hidden).toBe(true)
    f.source.release('right')
    f.tick()
    expect(f.opacity).toEqual([true, false])
  })

  it('watches only the chosen button', () => {
    const f = setup()
    f.w.sync({ ...ON, button: 'x1' }, true)
    f.tick()
    f.source.press('right')
    f.tick()
    expect(f.w.hidden).toBe(false)
    f.source.press('x1')
    f.tick()
    expect(f.w.hidden).toBe(true)
  })

  it('stops when the crosshair hides, and shows it again if it was hidden', () => {
    const f = setup()
    f.w.sync(ON, true)
    f.source.press('right')
    f.tick()
    expect(f.w.hidden).toBe(true)
    f.w.sync(ON, false)
    expect(f.w.polling).toBe(false)
    expect(f.intervals.size).toBe(0)
    expect(f.opacity).toEqual([true, false])
    const reads = f.source.reads
    f.tick()
    expect(f.source.reads).toBe(reads)
  })

  it('stops when the option is turned off', () => {
    const f = setup()
    f.w.sync(ON, true)
    f.source.press('right')
    f.tick()
    f.w.sync({ ...ON, enabled: false }, true)
    expect(f.w.polling).toBe(false)
    expect(f.opacity).toEqual([true, false])
  })

  it('a settings change restarts the poll with the new settings and shows the crosshair', () => {
    const f = setup()
    f.w.sync(ON, true)
    f.source.press('right')
    f.tick()
    f.w.sync({ ...ON, mode: 'toggle' }, true)
    expect(f.intervals.size).toBe(1)
    expect(f.w.hidden).toBe(false)
    f.tick() // still held: not a toggle click
    expect(f.w.hidden).toBe(false)
  })

  it('a failed read is reported, stops polling, shows the crosshair and does not restart on its own', () => {
    const f = setup()
    f.w.sync(ON, true)
    f.source.press('right')
    f.tick()
    f.source.failWith = new Error('boom')
    f.tick()
    expect(f.w.polling).toBe(false)
    expect(f.opacity).toEqual([true, false])
    expect(f.errors).toHaveLength(1)
    expect(f.errors[0]).toContain('boom')
    f.w.sync(ON, true) // data changed for another reason
    expect(f.w.polling).toBe(false)
    f.source.failWith = null
    f.w.sync(ON, false) // the crosshair hid
    f.w.sync(ON, true) // and is shown again: try again
    expect(f.w.polling).toBe(true)
  })
})
