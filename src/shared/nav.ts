/**
 * The navigation model: one source of truth for the pages, the groups they sit in, their icons and the
 * detail level each one needs. Both layouts read it:
 *  - 'grouped' (layout B, the default): one sidebar with the groups as headings;
 *  - 'rail' (layout A): an icon rail of the groups plus a panel listing the current group's pages.
 * Settings is not in a group: both layouts put it in their footer.
 *
 * A page marked 'advanced' is left out of the sidebar in Basic; it can still be opened from the search
 * (and from links on other pages). Nothing here touches the system; tests/nav-model.test.ts checks that
 * every page is placed exactly once.
 */
import { levelAllows, type DetailLevel } from './levels'

/**
 * Every page id. 'microphone' and 'sounds' are the ids that existed before the Audio page: opening them
 * lands on the Audio page and its tab (src/shared/audio-hub.ts), so they are not placed in the sidebar.
 */
export const PAGE_IDS = ['dashboard', 'bypass', 'boost', 'network', 'overlay', 'crosshair', 'gamma', 'games', 'library', 'settings', 'audio', 'microphone', 'tools', 'sounds', 'doctor', 'sessions', 'battery', 'screen'] as const
export type PageId = (typeof PAGE_IDS)[number]

/** Old page ids that open another page. */
export const PAGE_ALIASES: Readonly<Partial<Record<PageId, PageId>>> = { microphone: 'audio', sounds: 'audio' }

/** The pages that have a place in the navigation (every id except the aliases). */
export type NavPageId = Exclude<PageId, 'microphone' | 'sounds'>

/** Icon names; the renderer maps each to a lucide icon (components/nav-icons.ts). */
export type NavIconId =
  | 'home'
  | 'games'
  | 'library'
  | 'boost'
  | 'network'
  | 'bypass'
  | 'screen'
  | 'overlay'
  | 'crosshair'
  | 'gamma'
  | 'audio'
  | 'battery'
  | 'doctor'
  | 'tools'
  | 'sessions'
  | 'settings'
  | 'group-play'
  | 'group-performance'
  | 'group-display'
  | 'group-sound'
  | 'group-health'

export const NAV_GROUP_IDS = ['play', 'performance', 'display', 'sound', 'health'] as const
export type NavGroupId = (typeof NAV_GROUP_IDS)[number]

export interface NavPage {
  id: NavPageId
  icon: NavIconId
  /** The level the page needs to be listed in the sidebar. Its name is t(`shell.nav.${id}`). */
  min: DetailLevel
}

export interface NavGroup {
  id: NavGroupId
  icon: NavIconId
  /** Its name is t(`ui.nav.group.${id}`). */
  pages: readonly NavPage[]
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'play',
    icon: 'group-play',
    pages: [
      { id: 'dashboard', icon: 'home', min: 'basic' },
      { id: 'games', icon: 'games', min: 'basic' },
      { id: 'library', icon: 'library', min: 'advanced' }
    ]
  },
  {
    id: 'performance',
    icon: 'group-performance',
    pages: [
      { id: 'boost', icon: 'boost', min: 'basic' },
      { id: 'network', icon: 'network', min: 'basic' }, // netbasic: Basic shows Fix my connection, the status and the DNS in use,
      { id: 'bypass', icon: 'bypass', min: 'basic' }
    ]
  },
  {
    id: 'display',
    icon: 'group-display',
    pages: [
      { id: 'screen', icon: 'screen', min: 'basic' },
      { id: 'overlay', icon: 'overlay', min: 'basic' },
      { id: 'crosshair', icon: 'crosshair', min: 'basic' },
      { id: 'gamma', icon: 'gamma', min: 'advanced' }
    ]
  },
  {
    id: 'sound',
    icon: 'group-sound',
    pages: [{ id: 'audio', icon: 'audio', min: 'basic' }]
  },
  {
    id: 'health',
    icon: 'group-health',
    pages: [
      { id: 'battery', icon: 'battery', min: 'basic' },
      { id: 'doctor', icon: 'doctor', min: 'basic' },
      { id: 'tools', icon: 'tools', min: 'advanced' },
      { id: 'sessions', icon: 'sessions', min: 'advanced' }
    ]
  }
]

/** The page in the footer of both layouts. */
export const NAV_FOOTER_PAGE: NavPage = { id: 'settings', icon: 'settings', min: 'basic' }

/** Every placed page, groups first, then the footer. */
export const NAV_PAGES: readonly NavPage[] = [...NAV_GROUPS.flatMap((g) => g.pages), NAV_FOOTER_PAGE]

export function navPage(id: NavPageId): NavPage {
  const p = NAV_PAGES.find((x) => x.id === id)
  if (!p) throw new Error(`page ${id} is not in the navigation model`)
  return p
}

/** The page id after aliases ('microphone' -> 'audio'). */
export function canonicalPage(id: PageId): NavPageId {
  return (PAGE_ALIASES[id] ?? id) as NavPageId
}

/** The group a page sits in, or null for the footer page (Settings). */
export function groupOf(id: PageId): NavGroup | null {
  const page = canonicalPage(id)
  return NAV_GROUPS.find((g) => g.pages.some((p) => p.id === page)) ?? null
}

/**
 * The groups with the pages listed at `level`. The page being shown is always listed (it was opened from the
 * search or a link), so the sidebar never hides where the person is. A group left without pages is dropped.
 */
export function visibleNav(level: DetailLevel, current: PageId): NavGroup[] {
  const here = canonicalPage(current)
  return NAV_GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => levelAllows(level, p.min) || p.id === here) })).filter((g) => g.pages.length > 0)
}

/** The first page of a group listed at `level` (what a rail button opens). */
export function firstPageOf(group: NavGroupId, level: DetailLevel, current: PageId): NavPageId {
  const g = visibleNav(level, current).find((x) => x.id === group)
  const first = g?.pages[0]
  if (!first) throw new Error(`group ${group} has no page at level ${level}`)
  return first.id
}

/** The two navigation layouts (settings.navLayout). Absent: 'grouped'. */
export const NAV_LAYOUTS = ['grouped', 'rail'] as const
export type NavLayout = (typeof NAV_LAYOUTS)[number]

export function effectiveNavLayout(s: { navLayout?: NavLayout | undefined }): NavLayout {
  return s.navLayout ?? 'grouped'
}
