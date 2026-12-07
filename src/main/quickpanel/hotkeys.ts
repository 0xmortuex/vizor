/** The quick panel's rows in the one hotkey list (Settings › Keyboard shortcuts; src/main/hotkey-registry.ts). */
import { clearable, type HotkeyEntry, type HotkeySetter } from '../hotkey-registry'
import { QP_NAV_KEYS, type QpSnapshot } from '../../shared/quickpanel'

/** The toggle key, and the arrow / Enter / Esc keys the panel takes while it is open. */
export function quickPanelReports(s: QpSnapshot, setHotkey?: HotkeySetter): HotkeyEntry[] {
  const k = s.file.hotkey
  if (k === null) return []
  return [{ id: 'quickpanel.toggle', feature: 'quickpanel', label: 'hotkeys.action.quickpanel', accelerator: k, scope: 'global', enabled: s.file.enabled, problem: s.hotkeyProblem, settingId: 'quickpanel.key', alsoUses: [...QP_NAV_KEYS], ...clearable(setHotkey) }]
}
