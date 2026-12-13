/** boostui: the engine-start button's logic (src/renderer/src/pages/boostui/engine-logic.ts), with fake calls. */
import { describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import { engineIsOn, engineStatusLine, restingPhase, startEngine, stopEngine, type EngineCalls, type EngineFacts } from '../src/renderer/src/pages/boostui/engine-logic'

const t = i18nFor('en').t

const facts = (over: Partial<EngineFacts> = {}): EngineFacts => ({
  gameName: 'Shooter',
  classicEnabled: true,
  tweaks: 0,
  gameRunning: true,
  classicActive: false,
  advancedActive: false,
  ...over
})

function fakeCalls(over: { classicEmpty?: boolean; steps?: number; advancedFails?: string; restoreErrors?: string[]; restoreThrows?: string } = {}): EngineCalls & { log: string[] } {
  const log: string[] = []
  return {
    log,
    classicPreviewEmpty: async () => {
      log.push('classic:preview')
      return over.classicEmpty ?? false
    },
    classicApply: async () => void log.push('classic:apply'),
    advancedPreviewSteps: async () => {
      log.push('advanced:preview')
      return over.steps ?? 2
    },
    advancedApply: async () => {
      log.push('advanced:apply')
      if (over.advancedFails) throw new Error(over.advancedFails)
    },
    classicRestore: async () => {
      log.push('classic:restore')
      if (over.restoreThrows) throw new Error(over.restoreThrows)
      return { errors: over.restoreErrors ?? [] }
    },
    advancedRestore: async () => {
      log.push('advanced:restore')
      return { errors: [] }
    }
  }
}

describe('engine button: start', () => {
  it('applies the classic boost and the tweaks that are set up', async () => {
    const c = fakeCalls()
    expect(await startEngine(facts({ tweaks: 3 }), c, t)).toEqual(['classic', 'advanced'])
    expect(c.log).toEqual(['classic:preview', 'classic:apply', 'advanced:preview', 'advanced:apply'])
  })

  it('skips an empty classic plan and the tweaks while the game is not running', async () => {
    const c = fakeCalls({ classicEmpty: true })
    await expect(startEngine(facts({ tweaks: 3, gameRunning: false }), c, t)).rejects.toThrow(/Start Shooter first/)
    expect(c.log).toEqual(['classic:preview'])
  })

  it('says in plain words when nothing is set up', async () => {
    const c = fakeCalls()
    await expect(startEngine(facts({ classicEnabled: false }), c, t)).rejects.toThrow(/Nothing is set up to boost Shooter yet/)
    expect(c.log).toEqual([])
  })

  it('says when the boost would change nothing right now', async () => {
    await expect(startEngine(facts(), fakeCalls({ classicEmpty: true }), t)).rejects.toThrow(/would change nothing/)
  })

  it('a failing tweak after the classic boost is reported as partly on (the classic part stays on to be put back)', async () => {
    const c = fakeCalls({ advancedFails: 'helper not connected' })
    await expect(startEngine(facts({ tweaks: 1 }), c, t)).rejects.toThrow(/Part of the boost is on.*helper not connected/)
    expect(c.log).toContain('classic:apply')
  })

  it('a failing tweak with nothing else applied passes the reason on unchanged', async () => {
    const c = fakeCalls({ classicEmpty: true, advancedFails: 'helper not connected' })
    await expect(startEngine(facts({ tweaks: 1 }), c, t)).rejects.toThrow(/^helper not connected$/)
  })

  it('does not apply a part that is already on', async () => {
    const c = fakeCalls()
    expect(await startEngine(facts({ tweaks: 1, classicActive: true }), c, t)).toEqual(['advanced'])
    expect(c.log).not.toContain('classic:apply')
  })
})

describe('engine button: stop', () => {
  it('puts back both parts that are on', async () => {
    const c = fakeCalls()
    await stopEngine({ classicActive: true, advancedActive: true }, c, t)
    expect(c.log).toEqual(['classic:restore', 'advanced:restore'])
  })

  it('reports every restore problem together and still tries the other part', async () => {
    const c = fakeCalls({ restoreThrows: 'access denied' })
    await expect(stopEngine({ classicActive: true, advancedActive: true }, c, t)).rejects.toThrow(/Not everything could be put back: access denied/)
    expect(c.log).toEqual(['classic:restore', 'advanced:restore'])
    await expect(stopEngine({ classicActive: true, advancedActive: false }, fakeCalls({ restoreErrors: ['Steam.exe did not resume'] }), t)).rejects.toThrow(/Steam.exe did not resume/)
  })
})

describe('engine button: state', () => {
  it('is on when either part is on; an error shows until the next press', () => {
    expect(engineIsOn({ classicActive: false, advancedActive: true })).toBe(true)
    expect(engineIsOn({ classicActive: false, advancedActive: false })).toBe(false)
    expect(restingPhase(true, null)).toBe('on')
    expect(restingPhase(false, null)).toBe('off')
    expect(restingPhase(false, 'x')).toBe('error')
  })

  it('the status line says what is going on, in order of importance', () => {
    const base = { ...facts(), on: false, otherActive: null, pending: false }
    expect(engineStatusLine({ ...base, on: true }, t).tone).toBe('on')
    expect(engineStatusLine({ ...base, otherActive: 'Racer' }, t).text).toMatch(/on for Racer/)
    expect(engineStatusLine({ ...base, pending: true }, t).text).toMatch(/waiting for you/)
    expect(engineStatusLine({ ...base, classicEnabled: false }, t).tone).toBe('info')
    expect(engineStatusLine({ ...base, gameRunning: false }, t).text).toMatch(/not running/)
    expect(engineStatusLine(base, t).text).toMatch(/Press the button/)
  })
})
