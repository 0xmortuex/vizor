/**
 * The Doctor page's Basic view: one verdict for all the checks, and for each check that did not pass the
 * one place that fixes it (a page of the app, a setting on it, or an installer). This only points; the
 * fixing is done by that page's own controls, so nothing here changes the PC.
 */
import type { CheckStatus, DoctorCheck } from './doctor'
import type { NavPageId } from './nav'
import type { GuardPage } from './guard' // guard

export type DoctorVerdict = 'good' | 'look' | 'fix'

/** All passed: good. Any failure: fix. Otherwise (only warnings): look. */
export function doctorVerdict(counts: Readonly<Record<CheckStatus, number>>): DoctorVerdict {
  if (counts.fail > 0) return 'fix'
  if (counts.warn > 0) return 'look'
  return 'good'
}

/** The Basic list: failures first, then warnings, in the report's order within each. */
export function checksToFix(checks: readonly DoctorCheck[]): DoctorCheck[] {
  return [...checks.filter((c) => c.status === 'fail'), ...checks.filter((c) => c.status === 'warn')]
}

/** The Tools page tabs a fix can open. */
export type ToolsTabId = 'cleaner' | 'space' | 'memory' | 'startup' | 'saferun'

/** The label is a `doctor.fix.<label>` key. */
export type FixLabel = 'openHelper' | 'openHotkeys' | 'openAudio' | 'openBypass' | 'openOverlay' | 'openBackup' | 'openBlackBox' | 'openBoost' | 'openCleaner' | 'openGames' | 'openCoreIsolation' | 'openDriver' | 'turnOffAccel' | 'openWindowsSecurity' | 'allowGame' // uxfix; driververdict; mouseaccel; guard

export type DoctorFix =
  /** An installer card (components/DependencyCard) shown under the row. */
  | { kind: 'dependency'; dep: 'zapret' | 'vbcable' }
  /** Open a page, optionally a Tools tab, and scroll to an element (`data-search-id`) on it. */
  | { kind: 'open'; page: NavPageId; label: FixLabel; anchor?: string; toolsTab?: ToolsTabId; /** The place is only visible from this level: the click turns it on. */ level?: 'advanced' }
  /** uxfix: Windows Security's Core isolation page (opened, never changed), with a "Check again" next to it. */
  | { kind: 'core-isolation'; label: 'openCoreIsolation' }
  /** mouseaccel: Vizor turns Windows' mouse acceleration off itself (undone in Doctor › History). */
  | { kind: 'mouse-accel'; label: 'turnOffAccel' }
  /** guard: a Windows Security page (opened, never changed), with a "Check again" next to it. */
  | { kind: 'windows-security'; page: GuardPage; label: 'openWindowsSecurity' | 'allowGame' }
  /** planc step 5: done outside Vizor (a tool to close, a Windows or firmware setting); the page shows a disabled fix and why. */
  | { kind: 'outside' }

/** Where a check that did not pass is fixed; null for a passed check or one with no place in the app. */
export function doctorFix(check: Pick<DoctorCheck, 'id' | 'group' | 'status'>): DoctorFix | null {
  if (check.status === 'pass') return null
  switch (check.id) {
    case 'zapret-files':
      return { kind: 'dependency', dep: 'zapret' }
    case 'legacy-starters': // listed in Bypass › Zapret in the app (Advanced)
      return { kind: 'open', page: 'bypass', label: 'openBypass', level: 'advanced' }
    case 'blackbox':
      return { kind: 'open', page: 'settings', anchor: 'settings.blackbox', label: 'openBlackBox', level: 'advanced' }
    case 'cable':
      return { kind: 'dependency', dep: 'vbcable' }
    case 'helper':
      return { kind: 'open', page: 'settings', anchor: 'settings.helper', label: 'openHelper' }
    case 'hotkeys':
      return { kind: 'open', page: 'settings', anchor: 'settings.hotkeys', label: 'openHotkeys' }
    case 'mic-engine':
    case 'micdoc': // micdoc: the Audio page shows the notice with its two actions
      return { kind: 'open', page: 'audio', label: 'openAudio' }
    case 'power-plan':
    case 'game-mode':
      return { kind: 'open', page: 'boost', label: 'openBoost' }
    case 'driver-verdict': // driververdict: the graphics driver card (Doctor › Stutter)
      return { kind: 'open', page: 'doctor', anchor: 'driver.card', label: 'openDriver' }
    case 'temp-trend': // temptrend: cleaning dust is done by hand; "What to do" says how
      return { kind: 'outside' }
    case 'mouse-accel': // mouseaccel
      return { kind: 'mouse-accel', label: 'turnOffAccel' }
    case 'guard-rtp': // guard
      return { kind: 'windows-security', page: 'threat', label: 'openWindowsSecurity' }
    case 'disk-space':
      return { kind: 'open', page: 'tools', toolsTab: 'cleaner', label: 'openCleaner' }
    // uxfix: begin (the anti-cheat rows: a button only where one helps)
    case 'acgate-blocklist':
      return { kind: 'core-isolation', label: 'openCoreIsolation' }
    case 'acgate-games':
    case 'acgate-windivert':
      return { kind: 'open', page: 'games', label: 'openGames' }
  }
  // the other anti-cheat rows are fixed outside Vizor (a tool to close, a Windows or firmware setting): the "What to do" says where
  if (check.id.startsWith('acgate-')) return { kind: 'outside' }
  // uxfix: end
  if (check.id.startsWith('guard-cfa:')) return { kind: 'windows-security', page: 'allowApp', label: 'allowGame' } // guard: a game was blocked
  switch (check.group) {
    case 'bypass':
      return { kind: 'open', page: 'bypass', label: 'openBypass' }
    case 'overlay':
      return { kind: 'open', page: 'overlay', label: 'openOverlay' }
    case 'data':
      return { kind: 'open', page: 'settings', anchor: 'settings.backup', label: 'openBackup' }
    case 'game-ready':
      return { kind: 'open', page: 'games', label: 'openGames' }
    default:
      return null
  }
}
