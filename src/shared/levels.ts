/**
 * Detail levels: how much of the interface is shown.
 *
 *  - Basic (the default for a new install): the everyday pages and controls, in plain words.
 *  - Advanced: every page and every option.
 *  - Debug: raw numbers, logs, PIDs and evidence tables. Only available while Advanced is on; it is a
 *    separate switch, so turning Advanced off and on again keeps the Debug choice.
 *
 * Stored in the settings as `uiLevel` ('basic' | 'advanced') and `uiDebug` (boolean). Files written before
 * the levels have the older `uiMode` ('simple' | 'advanced', or nothing at all for the owner's install from
 * before the mode existed); those still load and map as: 'simple' -> Basic, 'advanced' -> Advanced,
 * nothing -> Advanced (so nobody's interface shrinks). Nothing here touches the system.
 */

export const DETAIL_LEVELS = ['basic', 'advanced', 'debug'] as const
/** The level a page, card, setting or search result needs before it is shown. */
export type DetailLevel = (typeof DETAIL_LEVELS)[number]

/** What the Basic | Advanced switch stores. */
export const UI_LEVELS = ['basic', 'advanced'] as const
export type UiLevel = (typeof UI_LEVELS)[number]

/** The settings fields the level is read from (the older `uiMode` included). */
export interface LevelSettings {
  uiLevel?: UiLevel | undefined
  uiDebug?: boolean | undefined
  uiMode?: 'simple' | 'advanced' | undefined
}

/** The Basic | Advanced choice in effect, with the older `uiMode` mapped. */
export function effectiveUiLevel(s: LevelSettings): UiLevel {
  if (s.uiLevel !== undefined) return s.uiLevel
  if (s.uiMode === 'simple') return 'basic'
  // 'advanced', or a file from before any mode existed: the full interface the owner already knows
  return 'advanced'
}

/** The highest level shown now: Debug only counts while Advanced is on. */
export function effectiveLevel(s: LevelSettings): DetailLevel {
  const level = effectiveUiLevel(s)
  if (level === 'advanced' && s.uiDebug === true) return 'debug'
  return level
}

export function levelRank(level: DetailLevel): number {
  return DETAIL_LEVELS.indexOf(level)
}

/** Something marked `min` is shown at `current`. */
export function levelAllows(current: DetailLevel, min: DetailLevel): boolean {
  return levelRank(current) >= levelRank(min)
}

/**
 * The settings patch that makes at least `wanted` the level in effect (Debug turns Advanced on as well).
 * Asking for Advanced leaves the Debug choice alone.
 */
export function levelPatch(wanted: DetailLevel): { uiLevel: UiLevel; uiDebug?: boolean } {
  if (wanted === 'debug') return { uiLevel: 'advanced', uiDebug: true }
  return { uiLevel: wanted }
}

/**
 * The patch for the Basic | Advanced switch alone. The Debug choice is kept as it is (it only shows while
 * Advanced is on), so going back to Advanced brings Debug back if it was on.
 */
export function uiLevelPatch(level: UiLevel): { uiLevel: UiLevel } {
  return { uiLevel: level }
}
