/** pivotlook: winter themes and the snow in the main window (src/shared/snow.ts). */
import { describe, expect, it } from 'vitest'
import { effectiveSnowDensity, flakeCount, FLAKES_PER_SCREEN, SNOW_FPS, SNOW_MAX_STEP, snowPause, SnowScheduler, snowShouldRun, type SnowConditions } from '../src/shared/snow'
import { isDarkTheme, isWinterTheme, THEME_IDS, WINTER_THEME_IDS } from '../src/shared/themes'
import { settingsPatchSchema } from '../src/shared/schemas'
import { applySettingsPatch } from '../src/main/store'
import { legacyDefaultData } from './legacy-data'

describe('winter themes', () => {
  it('are real themes (so tests/themes.test.ts checks their contrast), one of them light', () => {
    for (const id of WINTER_THEME_IDS) expect(THEME_IDS).toContain(id)
    expect(WINTER_THEME_IDS.filter((id) => !isDarkTheme(id))).toEqual(['light-ice'])
    expect(THEME_IDS.filter(isWinterTheme)).toEqual([...WINTER_THEME_IDS])
    expect(isWinterTheme('ocean')).toBe(false)
  })
})

describe('snow density', () => {
  it('auto (or absent) is light with a winter theme and off otherwise', () => {
    for (const s of [undefined, 'auto'] as const) {
      expect(effectiveSnowDensity(s, 'winter')).toBe('light')
      expect(effectiveSnowDensity(s, 'christmas')).toBe('light')
      expect(effectiveSnowDensity(s, 'light-ice')).toBe('light')
      expect(effectiveSnowDensity(s, 'warm-stone')).toBe('off')
      expect(effectiveSnowDensity(s, 'oled')).toBe('off')
    }
  })

  it('a chosen density wins over the theme', () => {
    expect(effectiveSnowDensity('off', 'winter')).toBe('off')
    expect(effectiveSnowDensity('heavy', 'warm-stone')).toBe('heavy')
    expect(effectiveSnowDensity('medium', 'christmas')).toBe('medium')
  })

  it('more flakes for a denser setting and a larger window, none when off', () => {
    expect(flakeCount('off', 1180, 800)).toBe(0)
    expect(flakeCount('light', 1180, 800)).toBe(FLAKES_PER_SCREEN.light)
    expect(flakeCount('light', 1180, 800)).toBeLessThan(flakeCount('medium', 1180, 800))
    expect(flakeCount('medium', 1180, 800)).toBeLessThan(flakeCount('heavy', 1180, 800))
    expect(flakeCount('light', 2360, 1600)).toBeGreaterThan(flakeCount('light', 1180, 800))
    // capped both ways
    expect(flakeCount('heavy', 10000, 10000)).toBe(Math.round(FLAKES_PER_SCREEN.heavy * 2.5))
    expect(flakeCount('light', 10, 10)).toBe(Math.round(FLAKES_PER_SCREEN.light * 0.4))
  })

  it('is stored in the settings; unknown values are refused', () => {
    let d = legacyDefaultData()
    expect(d.settings.snow).toBeUndefined()
    d = applySettingsPatch(d, { snow: 'heavy' })
    expect(d.settings.snow).toBe('heavy')
    expect(settingsPatchSchema.safeParse({ snow: 'blizzard' }).success).toBe(false)
  })
})

describe('when the snow may fall', () => {
  const on: SnowConditions = { density: 'light', pageVisible: true, gameRunning: false, reducedMotion: false }
  it('falls only when on, visible, no game and motion allowed', () => {
    expect(snowShouldRun(on)).toBe(true)
    expect(snowPause({ ...on, density: 'off' })).toBe('off')
    expect(snowPause({ ...on, pageVisible: false })).toBe('hidden')
    expect(snowPause({ ...on, gameRunning: true })).toBe('game')
    expect(snowPause({ ...on, reducedMotion: true })).toBe('reduced-motion')
    expect(snowShouldRun({ ...on, gameRunning: true, pageVisible: false })).toBe(false)
  })
})

/** A fake animation-frame queue: frames run only when the test says so. */
function fakeFrames(): { deps: ConstructorParameters<typeof SnowScheduler>[0]; pending: () => number; fire: (time: number) => void; steps: number[]; clears: number } {
  let next = 1
  const queue = new Map<number, (t: number) => void>()
  const out = {
    steps: [] as number[],
    clears: 0,
    pending: () => queue.size,
    fire: (time: number) => {
      const cbs = [...queue.values()]
      queue.clear()
      for (const cb of cbs) cb(time)
    },
    deps: {
      requestFrame: (cb: (t: number) => void) => {
        const id = next++
        queue.set(id, cb)
        return id
      },
      cancelFrame: (id: number) => void queue.delete(id),
      step: (dt: number) => void out.steps.push(dt),
      clear: () => void out.clears++
    }
  }
  return out
}

describe('SnowScheduler', () => {
  it('schedules nothing until started, and exactly one frame at a time while running', () => {
    const f = fakeFrames()
    const s = new SnowScheduler(f.deps)
    expect(s.running).toBe(false)
    expect(f.pending()).toBe(0)
    s.setRunning(true)
    s.setRunning(true)
    expect(s.running).toBe(true)
    expect(f.pending()).toBe(1)
    f.fire(1000)
    expect(f.pending()).toBe(1)
    expect(f.steps).toEqual([1 / SNOW_FPS])
  })

  it('stopping cancels the pending frame and clears the canvas: nothing runs afterwards', () => {
    const f = fakeFrames()
    const s = new SnowScheduler(f.deps)
    s.setRunning(true)
    f.fire(1000)
    s.setRunning(false)
    expect(s.running).toBe(false)
    expect(f.pending()).toBe(0)
    expect(f.clears).toBe(1)
    f.fire(2000)
    expect(f.steps).toHaveLength(1)
    s.setRunning(false)
    expect(f.clears).toBe(1)
  })

  it(`steps at most ${SNOW_FPS} times a second and never by more than ${SNOW_MAX_STEP}s`, () => {
    const f = fakeFrames()
    const s = new SnowScheduler(f.deps)
    s.setRunning(true)
    for (let t = 0; t <= 1000; t += 1000 / 60) f.fire(t)
    expect(f.steps.length).toBeLessThanOrEqual(SNOW_FPS + 1)
    expect(f.steps.length).toBeGreaterThanOrEqual(SNOW_FPS - 1)
    f.fire(5000) // after a long pause (e.g. a slow frame)
    expect(f.steps.at(-1)).toBe(SNOW_MAX_STEP)
  })

  it('restarting after a stop begins fresh (no jump for the time it was stopped)', () => {
    const f = fakeFrames()
    const s = new SnowScheduler(f.deps)
    s.setRunning(true)
    f.fire(0)
    f.fire(40)
    s.setRunning(false)
    s.setRunning(true)
    f.fire(60_000)
    expect(f.steps.at(-1)).toBe(1 / SNOW_FPS)
  })

  it('a step that stops the scheduler leaves no frame behind', () => {
    const f = fakeFrames()
    const s: SnowScheduler = new SnowScheduler({ ...f.deps, step: () => s.setRunning(false) })
    s.setRunning(true)
    f.fire(0)
    expect(s.running).toBe(false)
    expect(f.pending()).toBe(0)
  })
})
