/**
 * hotkeys: the one list of every Vizor hotkey (Settings › Keyboard shortcuts).
 *
 * - `RecordingShortcuts` wraps Electron's globalShortcut: it registers exactly as before and remembers what
 *   Windows answered (true / false) per accelerator. Every feature's registrar goes through it.
 * - `HotkeyRegistry` holds one report function per feature (`report`), each reading that feature's own
 *   settings and state. `overview()` asks them all and adds the registration answers and the conflicts
 *   (src/shared/hotkey-registry.ts).
 * - The `*Reports` functions below turn a feature's state into its report rows.
 */
import { globalShortcut } from 'electron'
import {
  buildOverview,
  normalizeHotkey,
  type HotkeyOverview,
  type HotkeyReport,
  type RegistrationRecord
} from '../shared/hotkey-registry'
import { QUICK_OWN_IDS, type QuickState } from '../shared/quick-actions'
import { digitAccelerators, type SboSnapshot } from '../shared/sboverlay'
import type { ScreenColorState } from '../shared/screen-color'
import { collectBindings, ownerKey } from '../shared/sound-hotkeys'
import type { SoundsSnapshot } from '../shared/sounds'
import type { Settings } from '../shared/schemas'
import type { HotkeyStatus } from '../shared/types'
import type { VoiceState } from '../shared/voice'
import type { VoiceFxSnapshot } from '../shared/voicefx'
import type { ObsState } from '../shared/obs' // obs

/** The globalShortcut calls the features use. */
export interface ShortcutBackend {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
  unregisterAll(): void
}

/** Registers through `base` unchanged and keeps Windows' answer per accelerator. */
export class RecordingShortcuts implements ShortcutBackend {
  private readonly records = new Map<string, RegistrationRecord>()

  constructor(
    private readonly base: () => ShortcutBackend,
    private readonly now: () => number = Date.now
  ) {}

  register(accelerator: string, callback: () => void): boolean {
    const ok = this.base().register(accelerator, callback)
    this.records.set(normalizeHotkey(accelerator), { accelerator, ok, at: this.now() })
    return ok
  }

  unregister(accelerator: string): void {
    this.base().unregister(accelerator)
    this.records.delete(normalizeHotkey(accelerator))
  }

  unregisterAll(): void {
    this.base().unregisterAll()
    this.records.clear()
  }

  list(): RegistrationRecord[] {
    return [...this.records.values()]
  }
}

/** The app's one recorder around Electron's globalShortcut (read lazily: tests never touch Electron). */
export const shortcuts = new RecordingShortcuts(() => globalShortcut)

export interface HotkeyRegistryDeps {
  records: () => RegistrationRecord[]
  safeMode: boolean
  /**
   * Safe mode only (screenshots, tests): keys to show as refused by Windows, from VIZOR_HOTKEYS_TAKEN
   * ("Ctrl+Alt+K,F9"). Safe mode registers nothing, so this is the only way to see that state there.
   */
  simulatedTaken?: readonly string[]
  now?: () => number
}

export class HotkeyRegistry {
  private readonly sources = new Map<string, () => HotkeyReport[]>()
  private readonly startedAt: number

  constructor(private readonly d: HotkeyRegistryDeps) {
    if (!d.safeMode && (d.simulatedTaken?.length ?? 0) > 0) throw new Error('Simulated taken hotkeys are for safe mode only.')
    this.startedAt = (d.now ?? Date.now)()
  }

  /** A feature reports its hotkeys: `list` reads its own settings each time the list is asked for. */
  report(source: string, list: () => HotkeyReport[]): void {
    if (this.sources.has(source)) throw new Error(`Hotkey source reported twice: ${source}`)
    this.sources.set(source, list)
  }

  overview(): HotkeyOverview {
    const reports: HotkeyReport[] = []
    for (const [source, list] of this.sources) {
      let rows: HotkeyReport[]
      try {
        rows = list()
      } catch (err) {
        throw new Error(`The hotkeys of "${source}" could not be read: ${(err as Error).message}`, { cause: err })
      }
      // An empty setting is "no key": nothing to list.
      reports.push(...rows.filter((r) => r.accelerator.trim() !== ''))
    }
    const simulated = (this.d.simulatedTaken ?? []).map((accelerator) => ({ accelerator, ok: false, at: this.startedAt }))
    return buildOverview(reports, [...this.d.records(), ...simulated], this.d.safeMode)
  }
}

/** Parses VIZOR_HOTKEYS_TAKEN. */
export function parseSimulatedTaken(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
}

// ---- what each feature reports --------------------------------------------------------------------

/** Overlay, gamma and crosshair (Settings › Hotkeys; src/main/hotkeys.ts registers them, always on). */
export function coreReports(s: Settings, problems: HotkeyStatus): HotkeyReport[] {
  const row = (feature: 'overlay' | 'gamma' | 'crosshair', accelerator: string): HotkeyReport => ({
    id: `${feature}.toggle`,
    feature,
    label: `hotkeys.action.${feature}`,
    accelerator,
    scope: 'global',
    enabled: true,
    problem: problems[feature],
    settingId: `p.settings.settings.settings.hotkeys.${feature}`
  })
  return [row('overlay', s.overlay.hotkey), row('crosshair', s.crosshair.hotkey), row('gamma', s.gamma.hotkey)]
}

/** Quick actions: Start/stop Bypass, Restore boost, Microphone on/off (Settings › Hotkeys). */
export function quickReports(q: QuickState): HotkeyReport[] {
  return QUICK_OWN_IDS.flatMap((id) => {
    const accelerator = q.file.hotkeys[id]
    if (accelerator === null) return []
    return [{ id: `quick.${id}`, feature: 'quick', label: `hotkeys.action.quick.${id}`, accelerator, scope: 'global', enabled: true, problem: q.problems[id], settingId: 'settings.hotkeys' } satisfies HotkeyReport]
  })
}

/** Sounds: Stop all, each sound, each category's next / random (Audio › Hotkeys). */
export function soundsReports(snap: SoundsSnapshot): HotkeyReport[] {
  const file = snap.file
  const enabled = file.settings.hotkeysEnabled
  return collectBindings(file).map((b): HotkeyReport => {
    const key = ownerKey(b.owner)
    const base = { id: `sounds.${key}`, feature: 'sounds' as const, accelerator: b.accelerator, scope: 'global' as const, enabled, problem: snap.hotkeyProblems[key] ?? null }
    switch (b.owner.kind) {
      case 'stop-all':
        return { ...base, label: 'hotkeys.action.stopAll', settingId: 'hotkeys.sounds.stopAll' }
      case 'sound': {
        const id = b.owner.id
        return { ...base, label: 'hotkeys.action.sound', labelVars: { name: file.sounds.find((s) => s.id === id)?.name ?? id }, settingId: 'p.sound.audio.hotkeys.audio.hotkeys.perSoundTitle' }
      }
      case 'category-next':
      case 'category-random': {
        const id = b.owner.id
        const name = file.categories.find((c) => c.id === id)?.name ?? id
        const label = b.owner.kind === 'category-next' ? 'hotkeys.action.categoryNext' : 'hotkeys.action.categoryRandom'
        return { ...base, label, labelVars: { name }, settingId: 'p.sound.audio.hotkeys.audio.hotkeys.categoryTitle' }
      }
    }
  })
}

/** Voice commands: the push-to-listen key (Settings › Voice commands; Advanced). */
export function voiceReports(v: VoiceState): HotkeyReport[] {
  const f = v.file
  if (f.pushKey === null) return []
  return [{ id: 'voice.push', feature: 'voice', label: 'hotkeys.action.voicePush', accelerator: f.pushKey, scope: 'global', enabled: f.enabled && f.mode === 'push', problem: v.keyProblem, settingId: 'hotkeys.voice.key' }]
}

/** Screen: the picture filter's on/off key. */
export function screenReports(s: ScreenColorState): HotkeyReport[] {
  const k = s.file.hotkey
  if (k === null) return []
  return [{ id: 'screen.filter', feature: 'screen', label: 'hotkeys.action.screenFilter', accelerator: k, scope: 'global', enabled: true, problem: s.hotkeyProblem, settingId: 'p.display.screencolor.screen.filter.hotkey' }]
}

/** Voice changer: start/stop (default Ctrl+Shift+F6). */
export function voiceFxReports(s: VoiceFxSnapshot): HotkeyReport[] {
  const k = s.file.hotkey
  if (k === null) return []
  return [{ id: 'voicefx.toggle', feature: 'voicefx', label: 'hotkeys.action.voicefx', accelerator: k, scope: 'global', enabled: true, problem: s.hotkeyProblem, settingId: 'p.sound.audio.voicefx.audio.vfx.key.field' }]
}

/** Soundboard overlay: the hold key, and the pads' number keys it takes while it is held. */
export function sboReports(s: SboSnapshot): HotkeyReport[] {
  const k = s.file.hotkey
  if (k === null) return []
  const digits = digitAccelerators(k, s.pads.length).map((d) => d.accelerator)
  return [{ id: 'sboverlay.hold', feature: 'sboverlay', label: 'hotkeys.action.sboHold', accelerator: k, scope: 'global', enabled: s.file.enabled, problem: s.hotkeyProblem, settingId: 'sboverlay.key', alsoUses: digits }]
}

// obs: begin
/** OBS: "Save the last N seconds" (Settings › OBS; the replay buffer must run in OBS). */
export function obsReports(s: ObsState): HotkeyReport[] {
  const k = s.file.clipHotkey
  if (k === null) return []
  return [{ id: 'obs.clip', feature: 'obs', label: 'hotkeys.action.obsClip', accelerator: k, scope: 'global', enabled: true, problem: s.hotkeyProblem, settingId: 'obs.clip' }]
}
// obs: end

/** Keys inside Vizor's window (components/SearchBar.tsx: Ctrl+K focuses the search). */
export function appReports(): HotkeyReport[] {
  return [{ id: 'app.search', feature: 'app', label: 'hotkeys.action.search', accelerator: 'CommandOrControl+K', scope: 'app', enabled: true, problem: null, settingId: null }]
}
