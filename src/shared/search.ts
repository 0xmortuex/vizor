/**
 * The search in the header (Ctrl+K): ranking, level filtering and grouping of what it finds. The entries
 * themselves are registered in the renderer (src/renderer/src/search/), already translated; everything here
 * is pure and unit tested (tests/search.test.ts).
 *
 * What is found:
 *  - settings: one card or control on a page, shown with its "Page › Card" breadcrumb; choosing it opens the
 *    page and scrolls to / highlights the element marked data-search-id="<anchor>";
 *  - features: an action that runs from the search (show the overlay, restore after a boost, ...);
 *  - pages: every page, also the ones Basic leaves out of the sidebar;
 *  - games: the person's own game profiles.
 *
 * Levels: an entry marked Advanced or Debug carries a tag. It is listed when the level in effect is at most
 * one step below it (Basic lists Advanced results, Advanced lists Debug results), so a search never hides
 * that something exists. Choosing a setting or feature above the level in effect first offers to turn that
 * level on (searchChoice); a page opens directly, because every page is reachable from the search.
 */
import { levelAllows, levelRank, type DetailLevel } from './levels'

export const SEARCH_KINDS = ['setting', 'feature', 'page', 'game'] as const
export type SearchKind = (typeof SEARCH_KINDS)[number]

export interface SearchItem {
  /** Unique over the whole index, e.g. "setting:settings.look.theme". */
  id: string
  kind: SearchKind
  title: string
  /** "Display › Screen › Resolution" for a setting, a short description for a page or game. */
  where: string
  /** Extra words that find it, in every language the person may type in. */
  keywords: readonly string[]
  /** The level it needs. */
  min: DetailLevel
}

/** Lower-case, Turkish dotted/dotless i folded, accents kept apart so "ses" does not find "şes". */
export function normalize(s: string): string {
  return s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/i̇/g, 'i').trim()
}

const WORD_SPLIT = /[\s/›>,.\-()&:]+/

/** How well one word of the query matches the item: 0 = not at all. */
function wordScore(item: SearchItem, word: string): number {
  const title = normalize(item.title)
  if (title === word) return 100
  if (title.startsWith(word)) return 80
  if (title.split(WORD_SPLIT).some((w) => w.startsWith(word))) return 60
  if (title.includes(word)) return 40
  const keywords = item.keywords.map(normalize)
  if (keywords.some((k) => k === word)) return 35
  if (keywords.some((k) => k.startsWith(word) || k.split(WORD_SPLIT).some((w) => w.startsWith(word)))) return 30
  const where = normalize(item.where)
  if (where.split(WORD_SPLIT).some((w) => w.startsWith(word))) return 20
  if (keywords.some((k) => k.includes(word))) return 15
  if (where.includes(word)) return 10
  return 0
}

/**
 * Higher is better; 0 = no match. Every word of the query has to match somewhere (title, keywords or
 * breadcrumb); the score is the sum. An empty query matches everything with 1.
 */
export function scoreSearchItem(item: SearchItem, query: string): number {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return 1
  let total = 0
  for (const w of words) {
    const s = wordScore(item, w)
    if (s === 0) return 0
    total += s
  }
  // the whole query as one phrase at the start of the title beats the same words scattered
  if (words.length > 1 && normalize(item.title).startsWith(normalize(query))) total += 50
  return total
}

/** An entry is listed at `level` when it is at most one level above it. */
export function searchListed(item: Pick<SearchItem, 'min'>, level: DetailLevel): boolean {
  return levelRank(item.min) <= levelRank(level) + 1
}

/** The entry is above the level in effect: it shows a tag naming its level. */
export function searchTag(item: Pick<SearchItem, 'min'>, level: DetailLevel): DetailLevel | null {
  return levelAllows(level, item.min) ? null : item.min
}

export interface SearchGroup<T extends SearchItem> {
  kind: SearchKind
  items: T[]
}

/**
 * The results for a query at a level: matching, listed entries, best first within each kind, the kinds in
 * the order Settings, Features, Pages, Games. Entries above the level in effect come after the ones at it
 * when the score is equal. `limit` caps each group.
 */
export function searchResults<T extends SearchItem>(items: readonly T[], query: string, level: DetailLevel, limit = 6): SearchGroup<T>[] {
  const scored = items
    .map((item, order) => ({ item, order, score: searchListed(item, level) ? scoreSearchItem(item, query) : 0 }))
    .filter((x) => x.score > 0)
  return SEARCH_KINDS.map((kind) => ({
    kind,
    items: scored
      .filter((x) => x.item.kind === kind)
      .sort((a, b) => b.score - a.score || Number(searchTag(a.item, level) !== null) - Number(searchTag(b.item, level) !== null) || a.order - b.order)
      .slice(0, limit)
      .map((x) => x.item)
  })).filter((g) => g.items.length > 0)
}

/** The results in the order the arrow keys move through them. */
export function flattenResults<T extends SearchItem>(groups: readonly SearchGroup<T>[]): T[] {
  return groups.flatMap((g) => g.items)
}

/** What choosing an entry does: open/run it, or first offer to turn on the level it needs. */
export type SearchChoice = { kind: 'open' } | { kind: 'offer-level'; level: DetailLevel }

export function searchChoice(item: Pick<SearchItem, 'min' | 'kind'>, level: DetailLevel): SearchChoice {
  if (item.kind === 'page' || item.kind === 'game' || levelAllows(level, item.min)) return { kind: 'open' }
  return { kind: 'offer-level', level: item.min }
}

/** Ids must be unique over the index; a duplicate is a registration mistake and is raised. */
export function assertUniqueIds(items: readonly Pick<SearchItem, 'id'>[]): void {
  const seen = new Set<string>()
  for (const i of items) {
    if (seen.has(i.id)) throw new Error(`search: the id "${i.id}" is registered twice`)
    seen.add(i.id)
  }
}

/** Comma-separated keyword text ("fps, frame rate") as words. */
export function keywordList(text: string): string[] {
  return text
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)
}
