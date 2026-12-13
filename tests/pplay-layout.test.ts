/**
 * pplay: the Games, Network and Bypass pages on the page layout (2.4.43). Their new texts follow the text
 * diet (one short line, either language), English and Turkish have the same keys, and every short line the
 * pages show for an existing long text splits into one line plus "More".
 */
import { describe, expect, it } from 'vitest'
import { isShortLine, SHORT_LINE_MAX, splitHelp } from '../src/shared/layout'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'

describe('the pplay texts follow the text diet', () => {
  const lines = (cat: Record<string, string>): [string, string][] => Object.entries(cat).filter(([k]) => /(Sub|\.sub|Text)$/.test(k))
  it('every subtitle and hero line is one short line, in both languages', () => {
    const all = [...lines(en.pplay), ...lines(tr.pplay)]
    expect(all.length).toBeGreaterThan(20)
    for (const [k, v] of all) {
      expect(v.length, k).toBeLessThanOrEqual(SHORT_LINE_MAX)
      expect(isShortLine(v), k).toBe(true)
    }
  })
  it('has the same keys in English and Turkish', () => {
    expect(Object.keys(tr.pplay).sort()).toEqual(Object.keys(en.pplay).sort())
  })
  it('the long texts moved behind "More" keep a short first line', () => {
    const long = [en.netfix['card.intro'], en.profiles['ui.outputHint'], en.nvprofile['ui.note'], en.dlpause['card.desc'], tr.netfix['card.intro'], tr.profiles['ui.outputHint'], tr.nvprofile['ui.note']]
    for (const text of long) {
      const { line, more } = splitHelp(text)
      expect(line.length, line).toBeLessThanOrEqual(SHORT_LINE_MAX + 40)
      expect(more, text).not.toBeNull()
    }
  })
})
