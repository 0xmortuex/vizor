/** The navigation model (src/shared/nav.ts): every page placed exactly once, Basic hides the Advanced pages. */
import { describe, expect, it } from 'vitest'
import { canonicalPage, firstPageOf, groupOf, NAV_FOOTER_PAGE, NAV_GROUP_IDS, NAV_GROUPS, NAV_PAGES, PAGE_ALIASES, PAGE_IDS, visibleNav, type PageId } from '../src/shared/nav'
import { i18nFor } from '../src/shared/i18n'

const ADVANCED_ONLY = ['library', 'gamma', 'tools', 'sessions']

describe('placement', () => {
  it('places every page id exactly once (aliases open their page instead)', () => {
    const placed = NAV_PAGES.map((p) => p.id)
    expect(new Set(placed).size).toBe(placed.length)
    for (const id of PAGE_IDS) {
      const n = placed.filter((p) => p === id).length
      if (id in PAGE_ALIASES) {
        expect(n, id).toBe(0)
        expect(placed).toContain(PAGE_ALIASES[id])
      } else {
        expect(n, id).toBe(1)
      }
    }
  })

  it('has the five groups in order, with Settings in the footer', () => {
    expect(NAV_GROUPS.map((g) => g.id)).toEqual([...NAV_GROUP_IDS])
    expect(NAV_FOOTER_PAGE.id).toBe('settings')
    expect(groupOf('settings')).toBeNull()
  })

  it('puts the pages in the agreed groups', () => {
    const of = (id: PageId): string | undefined => groupOf(id)?.id
    expect(['dashboard', 'games', 'library'].map((p) => of(p as PageId))).toEqual(['play', 'play', 'play'])
    expect(['boost', 'network', 'bypass'].map((p) => of(p as PageId))).toEqual(['performance', 'performance', 'performance'])
    expect(['screen', 'overlay', 'crosshair', 'gamma'].map((p) => of(p as PageId))).toEqual(['display', 'display', 'display', 'display'])
    expect(of('audio')).toBe('sound')
    expect(['battery', 'doctor', 'tools', 'sessions'].map((p) => of(p as PageId))).toEqual(['health', 'health', 'health', 'health'])
  })

  it('the old Microphone and Sounds ids belong to the Audio page', () => {
    expect(canonicalPage('microphone')).toBe('audio')
    expect(canonicalPage('sounds')).toBe('audio')
    expect(groupOf('sounds')?.id).toBe('sound')
  })

  it('every page and group has a name in both languages', () => {
    for (const lang of ['en', 'tr'] as const) {
      const { t } = i18nFor(lang)
      for (const p of NAV_PAGES) expect(t(`shell.nav.${p.id}`)).not.toBe(`shell.nav.${p.id}`)
      for (const g of NAV_GROUPS) expect(t(`ui.nav.group.${g.id}`)).not.toBe(`ui.nav.group.${g.id}`)
    }
  })
})

describe('levels', () => {
  const ids = (level: 'basic' | 'advanced' | 'debug', current: PageId = 'dashboard'): string[] => visibleNav(level, current).flatMap((g) => g.pages.map((p) => p.id))

  it('Basic hides exactly the Advanced pages', () => {
    const basic = ids('basic')
    for (const id of ADVANCED_ONLY) expect(basic, id).not.toContain(id)
    const all = NAV_GROUPS.flatMap((g) => g.pages.map((p) => p.id))
    expect(basic).toEqual(all.filter((id) => !ADVANCED_ONLY.includes(id)))
    expect(NAV_PAGES.filter((p) => p.min !== 'basic').map((p) => p.id).sort()).toEqual([...ADVANCED_ONLY].sort())
  })

  it('Advanced and Debug list every page', () => {
    const all = NAV_GROUPS.flatMap((g) => g.pages.map((p) => p.id))
    expect(ids('advanced')).toEqual(all)
    expect(ids('debug')).toEqual(all)
  })

  it('Basic still lists the page being shown when it was opened from the search', () => {
    expect(ids('basic', 'tools')).toContain('tools')
    expect(ids('basic', 'tools')).not.toContain('sessions')
  })

  it('no group is empty in Basic', () => {
    expect(visibleNav('basic', 'dashboard').map((g) => g.id)).toEqual([...NAV_GROUP_IDS])
  })

  it('a rail button opens the first page of its group listed at the level', () => {
    expect(firstPageOf('play', 'basic', 'dashboard')).toBe('dashboard')
    expect(firstPageOf('performance', 'basic', 'dashboard')).toBe('boost')
    expect(firstPageOf('health', 'basic', 'dashboard')).toBe('battery')
  })

  it('Basic lists Network in Performance, between Game boost and Bypass (netbasic)', () => {
    const perf = visibleNav('basic', 'dashboard').find((g) => g.id === 'performance')
    expect(perf?.pages.map((p) => p.id)).toEqual(['boost', 'network', 'bypass'])
  })
})
