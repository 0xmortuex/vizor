/**
 * corekeys: the overlay, gamma and crosshair hotkeys (Settings › Hotkeys) against Vizor's other keys.
 * The same check every other feature runs on its own key (one key compared over the `others` list the main
 * process builds from each feature's ownHotkeysNamed()), plus the three against each other. Keys are compared
 * as the "All keyboard shortcuts" list compares them (normalizeHotkey: Esc and Escape are one key).
 * Pure: the main process refuses the save with the returned sentence.
 */
import type { Translate } from './i18n'
import type { Settings } from './schemas'
import { normalizeHotkey } from './hotkey-registry'
import { prettyAccelerator, type AppHotkey } from './sound-hotkeys'

export const CORE_HOTKEYS = ['overlay', 'gamma', 'crosshair'] as const
export type CoreHotkey = (typeof CORE_HOTKEYS)[number]

type CoreSettings = Pick<Settings, CoreHotkey>

/**
 * Why `next` cannot be saved: a core hotkey that changed is on keys another Vizor action already uses
 * (`others`: every other feature's keys, named for a sentence) or another core hotkey uses. Null = fine.
 * Only a key that changes is checked, so a clash already stored does not block saving other settings.
 */
export function coreHotkeyRefusal(before: CoreSettings, next: CoreSettings, others: readonly AppHotkey[], t: Translate): string | null {
  for (const id of CORE_HOTKEYS) {
    const accel = next[id].hotkey
    const n = normalizeHotkey(accel)
    if (n === normalizeHotkey(before[id].hotkey)) continue
    const core = CORE_HOTKEYS.find((o) => o !== id && normalizeHotkey(next[o].hotkey) === n)
    const name = core ? t(`main.hotkeyName.${core}`) : others.find((o) => normalizeHotkey(o.accelerator) === n)?.name
    if (name !== undefined) return t('main.hotkeys.usedBy', { key: prettyAccelerator(accel), name })
  }
  return null
}
