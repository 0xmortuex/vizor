/**
 * layout: the rules behind the page layout system (components/layout.tsx, docs/DESIGN.md "Page layout").
 * Pure functions, so they are unit tested (tests/layout.test.ts):
 *  - the text diet: one short line under a setting, the rest behind "More";
 *  - which sub-views a level shows, and where the arrow keys move in a sub-navigation.
 */
import { levelAllows, type DetailLevel } from './levels'

/** The longest line the text diet allows under a setting in Basic (characters, either language). */
export const SHORT_LINE_MAX = 90

/** Words that end in a dot without ending the sentence, lower case (English and Turkish). */
const ABBREVIATIONS = ['e.g.', 'i.e.', 'etc.', 'vs.', 'örn.', 'bkz.', 'yak.', 'vb.', 'ms.', 'no.']

/**
 * The text diet's split: the first sentence stays on the line, the rest goes behind "More".
 * A text of one sentence keeps everything on the line (`more` is null). Whitespace is tidied.
 */
export function splitHelp(text: string): { line: string; more: string | null } {
  const clean = text.replace(/\s+/g, ' ').trim()
  const end = /[.!?:](?=\s)/g
  for (let m = end.exec(clean); m; m = end.exec(clean)) {
    const upTo = clean.slice(0, m.index + 1)
    const lastWord = upTo.slice(upTo.lastIndexOf(' ') + 1).toLowerCase()
    if (m[0] === '.' && ABBREVIATIONS.includes(lastWord)) continue
    // a colon only ends the line when a list or explanation follows; keep it with the rest otherwise
    if (m[0] === ':') continue
    const rest = clean.slice(m.index + 1).trim()
    return { line: upTo, more: rest === '' ? null : rest }
  }
  return { line: clean, more: null }
}

/** True when the text fits the text diet's one short line. */
export function isShortLine(text: string): boolean {
  return text.length <= SHORT_LINE_MAX && splitHelp(text).more === null
}

export interface ViewSpec {
  id: string
  /** The level needed to list the view. Absent: Basic. */
  min?: DetailLevel
}

/** The views listed at this level, in order. */
export function visibleViews<V extends ViewSpec>(views: readonly V[], level: DetailLevel): V[] {
  return views.filter((v) => levelAllows(level, v.min ?? 'basic'))
}

/** The view shown: the chosen one when it is listed, else the first listed one. Throws when none is listed. */
export function shownView(listed: readonly string[], chosen: string): string {
  if (listed.includes(chosen)) return chosen
  const first = listed[0]
  if (first === undefined) throw new Error('layout: a sub-navigation has no view at this level')
  return first
}

/** Where a key moves the selection in a sub-navigation (arrows wrap, Home/End jump), or null for other keys. */
export function viewAfterKey(listed: readonly string[], current: string, key: string): string | null {
  const n = listed.length
  if (n === 0) return null
  const i = Math.max(0, listed.indexOf(current))
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return listed[(i + 1) % n] ?? null
    case 'ArrowUp':
    case 'ArrowLeft':
      return listed[(i - 1 + n) % n] ?? null
    case 'Home':
      return listed[0] ?? null
    case 'End':
      return listed[n - 1] ?? null
    default:
      return null
  }
}

/**
 * The DOM event a search sends to a hidden sub-view that holds the element it wants to show
 * (search/highlight.ts). The view switcher listens for it and opens that view. `detail` is the view id.
 */
export const REVEAL_VIEW_EVENT = 'vizor:reveal-view'
/** The attribute that marks a sub-view panel, with its id as the value. */
export const REVEAL_VIEW_ATTR = 'data-reveal-view'

// ---- the fold: "More options (n)" (components/layout.tsx Fold, docs/vizor-plan-c.md section 5)

/** A row's state as the fold sees it: a row in a warning or danger state must not stay hidden. */
export type FoldTone = 'warn' | 'danger' | null

/**
 * What a fold shows from the rows registered in it (only rows rendered at the current level register):
 * the count on its label, whether to draw it at all, and whether a row needs a look (the fold then opens
 * by itself and its label gets a warning chip).
 */
export function foldSummary(rows: Iterable<FoldTone>): { count: number; drawn: boolean; needsLook: boolean } {
  let count = 0
  let needsLook = false
  for (const tone of rows) {
    count++
    if (tone !== null) needsLook = true
  }
  return { count, drawn: count > 0, needsLook }
}

