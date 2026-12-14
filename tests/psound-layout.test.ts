/**
 * psound: the Audio page in the page layout (2.4.43). Its section and group lines follow the text diet in
 * both languages, the App volumes tab is split into groups with a sub-navigation, and the micdoc notice is
 * the first notice on the page.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isShortLine, SHORT_LINE_MAX } from '../src/shared/layout'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'

const page = fs.readFileSync(new URL('../src/renderer/src/pages/Audio/index.tsx', import.meta.url), 'utf8')

describe('the Audio page texts follow the text diet', () => {
  it('every subtitle is one short line, in both languages', () => {
    const subs = (cat: Record<string, unknown>): [string, string][] => Object.entries(cat).filter(([k, v]) => typeof v === 'string' && /Sub$/.test(k)) as [string, string][]
    for (const [k, v] of [...subs(en.psound), ...subs(tr.psound)]) {
      expect(v.length, k).toBeLessThanOrEqual(SHORT_LINE_MAX)
      expect(isShortLine(v), k).toBe(true)
    }
    expect(isShortLine(en.psound.pageSub)).toBe(true)
    expect(isShortLine(tr.psound.pageSub)).toBe(true)
  })
  it('has the same keys in English and Turkish', () => {
    expect(Object.keys(tr.psound).sort()).toEqual(Object.keys(en.psound).sort())
  })
})

describe('the Audio page layout', () => {
  it('uses the page frame, the hero and groups for App volumes', () => {
    expect(page).toContain('<Page>')
    expect(page).toContain('<PageHeader')
    expect(page).toContain('<SubNavViews page="audio"')
    for (const id of ['volumes', 'devices', 'limiter', 'eq', 'crackle']) expect(page).toContain(`item('${id}'`) // planc step 4: one side list
  })
  it('keeps the search anchors of the App volumes cards', () => {
    expect(page).toContain('data-search-id="audio.mixer"')
    expect(page).toContain('data-search-id="dpcdoc.audio"')
    expect(page).toContain('data-search-id="audio.hotkeys"')
  })
  it('shows the micdoc notice first, right under the hero', () => {
    const hero = page.indexOf('<AudioStrip')
    const micdoc = page.indexOf('<MicDocNotice')
    expect(hero).toBeGreaterThan(0)
    expect(micdoc).toBeGreaterThan(hero)
    for (const other of ['<MicSystemNotice', '<MicMissingDeviceNotice', '<DevWatchNotice']) expect(page.indexOf(other)).toBeGreaterThan(micdoc)
  })
})
