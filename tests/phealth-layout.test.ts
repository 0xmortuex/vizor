/**
 * phealth: the Devices & health pages (and Library, Gamma light) in the page layout. Their new texts follow
 * the text diet (every line one short sentence), in both languages with the same keys, and every page
 * now uses the layout frame instead of the old PageHead.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SHORT_LINE_MAX } from '../src/shared/layout'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'

const PAGES = ['Battery', 'Doctor', 'Tools', 'Sessions', 'Library', 'Gamma', 'LibraryDetail', 'Boost'] // planc 6a/6c: the last two old frames

describe('the phealth texts', () => {
  it('are one short line each, in both languages', () => {
    for (const [k, v] of [...Object.entries(en.phealth), ...Object.entries(tr.phealth)]) expect(typeof v === 'string' ? v.length : Infinity, k).toBeLessThanOrEqual(SHORT_LINE_MAX)
  })
  it('have the same keys in English and Turkish', () => {
    expect(Object.keys(tr.phealth).sort()).toEqual(Object.keys(en.phealth).sort())
  })
})

describe('the converted pages', () => {
  it.each(PAGES)('%s uses Page and PageHeader, not the old frame', (name) => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'src', 'pages', `${name}.tsx`), 'utf8')
    expect(src).toContain('<PageHeader')
    expect(src).not.toMatch(/<PageHead\b[^e]/)
    expect(src).not.toContain('className="page"')
  })
})
