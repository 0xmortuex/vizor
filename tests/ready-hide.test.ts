/** dashwarn: the readiness card's "Got it" fingerprint and the "new or worse" rule (src/shared/ready-hide.ts). */
import { describe, expect, it } from 'vitest'
import { findingTotal, hideFingerprint, isNewOrWorse, readyFindings, readyFingerprintSchema, type ReadyFinding } from '../src/shared/ready-hide'
import { applyGuidePatch, createDefaultGuideFile, guideFileSchema, guidePatchSchema } from '../src/shared/guide'
import type { ReadyReason } from '../src/shared/friendly'

const doctor = { fail: 0, warn: 3, audioFail: 0, audioWarn: 0 }
const reasons: ReadyReason[] = [
  { id: 'fps', severity: 'almost', text: 'The overlay cannot read FPS yet.' },
  { id: 'doctor-warn', severity: 'almost', text: 'The Doctor has a few things worth a look.' }
]
const games = [
  { gameId: 'roblox', items: [{ cause: 'background', level: 'watch' as const }, { cause: 'space', level: 'fine' as const }] },
  { gameId: 'cs2', items: null }
]

describe('readyFindings', () => {
  it('lists the reasons with the Doctor counts and the forecast items that are not fine', () => {
    const f = readyFindings(reasons, doctor, games)
    expect(f).toEqual([
      { key: 'ready:fps', rank: 1, count: 1 },
      { key: 'ready:doctor-warn', rank: 1, count: 3 },
      { key: 'game:roblox:background', rank: 1, count: 1 }
    ])
    expect(findingTotal(f)).toBe(5)
  })

  it('a reason that needs attention is rank 2; a fix item is rank 2', () => {
    const f = readyFindings([{ id: 'doctor-fail', severity: 'attention', text: '' }], { fail: 2, warn: 0, audioFail: 1, audioWarn: 0 }, [{ gameId: 'g', items: [{ cause: 'heat', level: 'fix' }] }])
    expect(f).toEqual([
      { key: 'ready:doctor-fail', rank: 2, count: 1 },
      { key: 'game:g:heat', rank: 2, count: 1 }
    ])
  })
})

describe('isNewOrWorse', () => {
  const base = readyFindings(reasons, doctor, games)
  const hidden = hideFingerprint(base, undefined)
  const withKey = (key: string, change: Partial<ReadyFinding>): ReadyFinding[] => base.map((f) => (f.key === key ? { ...f, ...change } : f))

  it('never hidden: any finding shows the card', () => {
    expect(isNewOrWorse(base, undefined)).toBe(true)
    expect(isNewOrWorse([], undefined)).toBe(false)
  })

  it('the same findings stay hidden', () => {
    expect(isNewOrWorse(base, hidden)).toBe(false)
  })

  it('a new item brings the card back', () => {
    expect(isNewOrWorse([...base, { key: 'ready:hotkey', rank: 1, count: 1 }], hidden)).toBe(true)
  })

  it("a game's count going up (a new forecast item) brings it back", () => {
    expect(isNewOrWorse([...base, { key: 'game:roblox:memory', rank: 1, count: 1 }], hidden)).toBe(true)
  })

  it("the Doctor's warnings going up brings it back", () => {
    expect(isNewOrWorse(withKey('ready:doctor-warn', { count: 4 }), hidden)).toBe(true)
  })

  it('a level going up (watch -> fix, warn -> fail) brings it back', () => {
    expect(isNewOrWorse(withKey('game:roblox:background', { rank: 2 }), hidden)).toBe(true)
    expect(isNewOrWorse(withKey('ready:fps', { rank: 2 }), hidden)).toBe(true)
  })

  it('fixed items, fewer findings or a lower level never bring it back', () => {
    expect(isNewOrWorse(base.slice(1), hidden)).toBe(false)
    expect(isNewOrWorse([], hidden)).toBe(false)
    expect(isNewOrWorse(withKey('ready:doctor-warn', { count: 1 }), hidden)).toBe(false)
  })

  it('a fixed item that comes back at the same level stays hidden', () => {
    const later = hideFingerprint(base.slice(1), hidden) // hidden again after the FPS reason went away
    expect(isNewOrWorse(base, later)).toBe(false)
  })

  it('hiding again keeps the highest level and count seen', () => {
    const worse = withKey('ready:doctor-warn', { count: 6 })
    const fp = hideFingerprint(withKey('ready:doctor-warn', { count: 1 }), hideFingerprint(worse, undefined))
    expect(fp['ready:doctor-warn']).toEqual({ r: 1, n: 6 })
  })
})

describe('guide.json keeps the fingerprint', () => {
  it('is optional, patched and validated', () => {
    const file = createDefaultGuideFile()
    expect(guideFileSchema.parse(file).readyHidden).toBeUndefined()
    const fp = hideFingerprint(readyFindings(reasons, doctor, games), undefined)
    const patch = guidePatchSchema.parse({ readyHidden: fp })
    const next = applyGuidePatch(file, patch)
    expect(guideFileSchema.parse(next).readyHidden).toEqual(fp)
    expect(applyGuidePatch(next, { wizard: 'done' }).readyHidden).toEqual(fp)
  })

  it('refuses a level outside 1..2 and too many keys', () => {
    expect(readyFingerprintSchema.safeParse({ a: { r: 3, n: 1 } }).success).toBe(false)
    const many = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`k${i}`, { r: 1, n: 1 }]))
    expect(readyFingerprintSchema.safeParse(many).success).toBe(false)
  })
})
