/**
 * The detail levels in the renderer (rules: src/shared/levels.ts; how to use: docs/DESIGN.md).
 *
 *   const { level, allows } = useLevel()
 *   <Level min="advanced">…shown in Advanced and Debug…</Level>
 *   <Level min="debug">…raw numbers, logs, PIDs…</Level>
 *
 * Basic is the default. Marking something with a level hides it below that level; nothing else changes.
 */
import { useCallback, type ReactNode } from 'react'
import { effectiveLevel, effectiveUiLevel, levelAllows, levelPatch, uiLevelPatch, type DetailLevel, type UiLevel } from '../../shared/levels'
import type { SettingsPatch } from '../../shared/schemas'
import { invoke } from './api'
import { useT } from './i18n'
import { useApp } from './state'

export interface LevelApi {
  /** The highest level shown now ('debug' only while Advanced is on). */
  level: DetailLevel
  /** The Basic | Advanced switch. */
  uiLevel: UiLevel
  /** The Debug switch as stored (it only counts while Advanced is on). */
  debugOn: boolean
  /** Something marked `min` is shown now. */
  allows: (min: DetailLevel) => boolean
  setUiLevel: (level: UiLevel) => Promise<unknown>
  setDebug: (on: boolean) => Promise<unknown>
  /** Turn on at least `level` (from the search's offer). */
  raiseTo: (level: DetailLevel) => Promise<unknown>
}

export function useLevel(): LevelApi {
  const { data, run } = useApp()
  const t = useT()
  const s = data.settings
  const level = effectiveLevel(s)
  const save = useCallback((patch: SettingsPatch) => run(t('ui.level.run'), () => invoke('settings:update', patch)), [run, t])
  return {
    level,
    uiLevel: effectiveUiLevel(s),
    debugOn: s.uiDebug === true,
    allows: (min) => levelAllows(level, min),
    setUiLevel: (l) => save(uiLevelPatch(l)),
    setDebug: (on) => save({ uiDebug: on }),
    raiseTo: (l) => save(levelPatch(l))
  }
}

/** Shows its children only at `min` or above. */
export function Level({ min, children }: { min: DetailLevel; children: ReactNode }): ReactNode {
  const { allows } = useLevel()
  return allows(min) ? children : null
}
