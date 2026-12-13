/**
 * layout: the page layout system. The text diet's split, the sub-navigation's rules, the layout texts'
 * length, and the components' markup (rendered to HTML with the app state and language mocked).
 */
import { createElement as h, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Gauge, Info, Settings2 } from 'lucide-react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isShortLine, REVEAL_VIEW_ATTR, SHORT_LINE_MAX, shownView, splitHelp, viewAfterKey, visibleViews } from '../src/shared/layout'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'

const state = vi.hoisted(() => ({ uiLevel: 'basic' as 'basic' | 'advanced', uiDebug: false, tab: 'general' }))

vi.mock('../src/renderer/src/state', () => ({
  useApp: () => ({ data: { settings: { uiLevel: state.uiLevel, uiDebug: state.uiDebug } }, run: async () => undefined })
}))
vi.mock('../src/renderer/src/i18n', async () => {
  const { i18nFor } = await import('../src/shared/i18n')
  const i = i18nFor('en')
  return { useT: () => i.t, useI18n: () => i }
})
vi.mock('../src/renderer/src/search/tabs', () => ({
  useSearchTab: (_page: string, tabs: readonly string[], initial: string) => {
    const tab = tabs.includes(state.tab) ? state.tab : initial
    return [tab, () => undefined]
  },
  requestSearchTab: () => undefined
}))

// The renderer's .tsx is not part of this tsconfig (no JSX there): load it by a path tsc does not follow.
type Comp = FunctionComponent<Record<string, unknown>>
const dsPath = '../src/renderer/src/components/ds'
const { CardGrid, More, PageHeader, PageHero, Rows, Section, SettingRow, SubNavViews, Tile } = (await import(/* @vite-ignore */ dsPath)) as Record<'CardGrid' | 'More' | 'PageHeader' | 'PageHero' | 'Rows' | 'Section' | 'SettingRow' | 'SubNavViews' | 'Tile', Comp>

beforeEach(() => {
  state.uiLevel = 'basic'
  state.uiDebug = false
  state.tab = 'general'
})

describe('the text diet split', () => {
  it('keeps the first sentence on the line and folds the rest', () => {
    expect(splitHelp('Gives Windows a head start. The tray icon shows the time left.')).toEqual({ line: 'Gives Windows a head start.', more: 'The tray icon shows the time left.' })
  })
  it('keeps a single sentence whole', () => {
    expect(splitHelp('Makes the whole window larger or smaller.')).toEqual({ line: 'Makes the whole window larger or smaller.', more: null })
    expect(splitHelp('No dot at the end')).toEqual({ line: 'No dot at the end', more: null })
  })
  it('does not split at abbreviations, version numbers or a colon', () => {
    expect(splitHelp('Apps, e.g. Discord, stay open. Rest.').line).toBe('Apps, e.g. Discord, stay open.')
    expect(splitHelp('Örn. Discord açık kalır. Gerisi.').line).toBe('Örn. Discord açık kalır.')
    expect(splitHelp('Version 2.4.43 is here. Rest.').line).toBe('Version 2.4.43 is here.')
    expect(splitHelp('Off: Vizor shows none of them. The switches keep their settings.').line).toBe('Off: Vizor shows none of them.')
  })
  it('tidies whitespace', () => {
    expect(splitHelp('  One.\n   Two.  ')).toEqual({ line: 'One.', more: 'Two.' })
  })
  it('says what fits one short line', () => {
    expect(isShortLine('Short and sweet.')).toBe(true)
    expect(isShortLine('One. Two.')).toBe(false)
    expect(isShortLine('x'.repeat(SHORT_LINE_MAX + 1))).toBe(false)
  })
})

describe('the layout texts follow the text diet', () => {
  const lines = (cat: Record<string, unknown>): [string, string][] =>
    Object.entries(cat).filter(([k, v]) => typeof v === 'string' && /(Desc|Sub|\.sub)$/.test(k)) as [string, string][]
  it('every subtitle and row line is one short line, in both languages', () => {
    for (const [k, v] of [...lines(en.layout), ...lines(tr.layout)]) expect(v.length, k).toBeLessThanOrEqual(SHORT_LINE_MAX)
    expect(lines(en.layout).length).toBeGreaterThan(20)
  })
  it('has the same keys in English and Turkish', () => {
    expect(Object.keys(tr.layout).sort()).toEqual(Object.keys(en.layout).sort())
  })
})

describe('the sub-navigation rules', () => {
  const views = [{ id: 'a' }, { id: 'b', min: 'advanced' as const }, { id: 'c', min: 'debug' as const }, { id: 'd' }]
  it('lists the views a level allows', () => {
    expect(visibleViews(views, 'basic').map((v) => v.id)).toEqual(['a', 'd'])
    expect(visibleViews(views, 'advanced').map((v) => v.id)).toEqual(['a', 'b', 'd'])
    expect(visibleViews(views, 'debug').map((v) => v.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('shows the chosen view, or the first listed one when it is not listed', () => {
    expect(shownView(['a', 'd'], 'd')).toBe('d')
    expect(shownView(['a', 'd'], 'b')).toBe('a')
    expect(() => shownView([], 'a')).toThrow(/no view/)
  })
  it('moves with the arrow keys (wrapping), Home and End', () => {
    const ids = ['a', 'b', 'c']
    expect(viewAfterKey(ids, 'a', 'ArrowDown')).toBe('b')
    expect(viewAfterKey(ids, 'c', 'ArrowDown')).toBe('a')
    expect(viewAfterKey(ids, 'a', 'ArrowUp')).toBe('c')
    expect(viewAfterKey(ids, 'b', 'ArrowRight')).toBe('c')
    expect(viewAfterKey(ids, 'b', 'Home')).toBe('a')
    expect(viewAfterKey(ids, 'a', 'End')).toBe('c')
    expect(viewAfterKey(ids, 'a', 'Enter')).toBeNull()
    expect(viewAfterKey([], 'a', 'ArrowDown')).toBeNull()
  })
})

describe('the layout components', () => {
  const html = (el: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(el)

  it('PageHeader: the title, one line and the actions', () => {
    const out = html(h(PageHeader, { title: 'Settings', description: 'Pick a group.', actions: h('button', null, 'Go') }))
    expect(out).toContain('<h1>Settings</h1>')
    expect(out).toContain('Pick a group.')
    expect(out).toContain('<button>Go</button>')
  })

  it('PageHero: a named landmark with its tone, icon, eyebrow, title and actions', () => {
    const out = html(h(PageHero, { label: 'Ready check', tone: 'ok', icon: Gauge, eyebrow: 'Readiness', title: 'Ready to play', actions: h('button', null, 'Got it') }, h('p', null, 'All good')))
    expect(out).toMatch(/<section class="lyt-hero[^"]*" data-tone="ok" aria-label="Ready check"/)
    expect(out).toContain('lyt-hero-icon')
    expect(out).toContain('Readiness')
    expect(out).toContain('Ready to play')
    expect(out).toContain('All good')
    expect(out).toContain('lyt-hero-actions')
  })

  it('Section: an uppercase heading tied to its region; hidden below its level', () => {
    const out = html(h(Section, { title: 'Quick keys', sub: 'Overlay and more.', searchId: 'x.sec' }, h('p', null, 'body')))
    expect(out).toMatch(/aria-labelledby="([^"]+)" data-search-id="x.sec"/)
    const id = /aria-labelledby="([^"]+)"/.exec(out)?.[1]
    expect(out).toContain(`<h2 id="${id}">Quick keys</h2>`)
    expect(html(h(Section, { title: 'Adv', min: 'advanced' }, 'body'))).toBe('')
    state.uiLevel = 'advanced'
    expect(html(h(Section, { title: 'Adv', min: 'advanced' }, 'body'))).toContain('Adv')
  })

  it('CardGrid and Rows: fixed columns and a row list', () => {
    expect(html(h(CardGrid, { columns: 3 }, 'x'))).toBe('<div class="lyt-grid" data-cols="3">x</div>')
    expect(html(h(Rows, null, 'x'))).toBe('<div class="lyt-rows">x</div>')
  })

  it('SettingRow: one line, the control in its own right-hand column, long help folded under More', () => {
    const out = html(h(SettingRow, { title: 'Wait before starting', help: 'Gives Windows a head start. The tray icon shows the time left.', searchId: 'startopts.delay' }, h('button', null, 'ctl')))
    expect(out).toContain('data-search-id="startopts.delay"')
    expect(out).toContain('<span class="desc">Gives Windows a head start.</span>')
    expect(out).toMatch(/<details class="lyt-more"><summary aria-label="More about Wait before starting">More<\/summary><div class="lyt-more-body">The tray icon shows the time left.<\/div><\/details>/)
    expect(out).toContain('<div class="ds-setting-row-control"><button>ctl</button></div>')
    const plain = html(h(SettingRow, { title: 'Size', desc: 'Larger or smaller.' }, 'c'))
    expect(plain).not.toContain('lyt-more')
    expect(html(h(SettingRow, { title: 'Debug', min: 'advanced' }, 'c'))).toBe('')
    expect(html(h(SettingRow, { title: 'T', extra: h('em', null, 'refused') }, 'c'))).toContain('<div class="ds-setting-row-extra"><em>refused</em></div>')
  })

  it('More: a native disclosure with its own label', () => {
    expect(html(h(More, { label: 'What it does' }, 'text'))).toBe('<details class="lyt-more"><summary>What it does</summary><div class="lyt-more-body">text</div></details>')
  })

  it('Tile: an accent glow only while active', () => {
    expect(html(h(Tile, { label: 'Game boost', value: 'Active', active: true, onClick: () => undefined }))).toContain('data-active="true"')
    expect(html(h(Tile, { label: 'Game boost', value: 'Idle', onClick: () => undefined }))).not.toContain('data-active')
  })

  describe('SubNavViews', () => {
    const views = [
      { id: 'general', label: 'General', sub: 'Language.', icon: Settings2, content: h('p', { 'data-search-id': 'settings.language' }, 'G') },
      { id: 'advanced', label: 'Advanced', icon: Settings2, min: 'advanced' as const, content: h('p', null, 'A') },
      { id: 'about', label: 'About', icon: Info, content: h('p', { 'data-search-id': 'pivotlook.about' }, 'B') }
    ]
    const render = (): string => html(h(SubNavViews, { page: 'settings', label: 'Settings groups', views, initial: 'general' }))

    it('lists the views of the level as tabs, the chosen one selected and focusable', () => {
      const out = render()
      expect(out).toContain('role="tablist" aria-orientation="vertical" aria-label="Settings groups"')
      expect(out.match(/role="tab"/g)).toHaveLength(2)
      expect(out).toMatch(/aria-selected="true"[^>]*tabindex="0" data-view="general"/)
      expect(out).toMatch(/aria-selected="false"[^>]*tabindex="-1" data-view="about"/)
      expect(out).not.toContain('data-view="advanced"')
    })

    it('keeps every view mounted, the others hidden and marked for the search', () => {
      const out = render()
      expect(out).toMatch(new RegExp(`role="tabpanel"[^>]*${REVEAL_VIEW_ATTR}="general"`))
      expect(out).toMatch(new RegExp(`role="tabpanel"[^>]*hidden=""[^>]*${REVEAL_VIEW_ATTR}="about"`))
      expect(out).toContain('data-search-id="pivotlook.about"') // reachable by the search while hidden
      expect(out).not.toContain('>A</p>') // a view above the level renders nothing
    })

    it('opens the chosen view, and falls back to the first when the chosen one is above the level', () => {
      state.tab = 'about'
      expect(render()).toMatch(/aria-selected="true"[^>]*data-view="about"/)
      state.tab = 'advanced'
      expect(render()).toMatch(/aria-selected="true"[^>]*data-view="general"/)
      state.uiLevel = 'advanced'
      expect(render()).toMatch(/aria-selected="true"[^>]*data-view="advanced"/)
      expect(render()).toContain('>A</p>')
    })
  })
})
