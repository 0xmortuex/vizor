/**
 * boostui: "Auto boost when a game opens", one switch for every game (Settings `autoBoost`, default off).
 *
 * It does not add a second way to boost: at a game's start the controller still runs the classic boost
 * (close / pause / priority / power plan) and the advanced boost (tweaks) through their own services. This
 * file only decides whether they start by themselves:
 * - a game's own "apply when the game starts" switches (`boost.auto`, the advanced `auto`) keep working
 *   as before, with the global switch on or off;
 * - with the global switch on, every game whose boost is set up starts by itself too, unless the owner
 *   left that game out (`skip`, the per-game opt-out).
 * Undoing at game exit is unchanged: whatever was applied for the game is put back when it closes.
 * Pure: no I/O.
 */
import { z } from 'zod'

export const autoBoostSettingsSchema = z.object({
  /** The global switch. */
  on: z.boolean(),
  /** Game ids left out of the global switch (their own per-game switches still count). */
  skip: z.array(z.string().min(1).max(80)).max(500)
})
export type AutoBoostSettings = z.infer<typeof autoBoostSettingsSchema>

export const AUTO_BOOST_OFF: AutoBoostSettings = { on: false, skip: [] }

/** The stored setting, or the default (off) when the file has none. */
export function autoBoostOf(settings: { autoBoost?: AutoBoostSettings | undefined }): AutoBoostSettings {
  return settings.autoBoost ?? AUTO_BOOST_OFF
}

/** True when the global switch starts this game's boost by itself (on, and the game is not left out). */
export function globalAutoFor(settings: { autoBoost?: AutoBoostSettings | undefined }, gameId: string): boolean {
  const a = autoBoostOf(settings)
  return a.on && !a.skip.includes(gameId)
}

/**
 * What the classic boost does when this game starts:
 * - 'apply': applied by itself (the game's own auto switch, or the global switch);
 * - 'ask': the "boost is ready" notification (set up, but nothing starts it by itself);
 * - 'none': the classic boost is not set up for this game.
 */
export function classicStartAction(game: { id: string; boost: { enabled: boolean; auto: boolean } }, settings: { autoBoost?: AutoBoostSettings | undefined }): 'apply' | 'ask' | 'none' {
  if (!game.boost.enabled) return 'none'
  return game.boost.auto || globalAutoFor(settings, game.id) ? 'apply' : 'ask'
}

/** True when the advanced boost (tweaks) applies by itself at this game's start. */
export function advancedStartsByItself(config: { auto: boolean; tweaks: readonly unknown[] }, globalAuto: boolean): boolean {
  return config.tweaks.length > 0 && (config.auto || globalAuto)
}

/** The setting with the global switch turned on or off (the opt-out list is kept). */
export function withAutoBoost(current: AutoBoostSettings, on: boolean): AutoBoostSettings {
  return { on, skip: [...current.skip] }
}

/** The setting with one game left out of (skip true) or back in (skip false) the global switch. */
export function withGameSkipped(current: AutoBoostSettings, gameId: string, skip: boolean): AutoBoostSettings {
  const rest = current.skip.filter((id) => id !== gameId)
  return { on: current.on, skip: skip ? [...rest, gameId] : rest }
}
