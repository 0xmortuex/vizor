/**
 * hotkeys: the one list of every Vizor hotkey (Settings › Keyboard shortcuts).
 *
 * - `RecordingShortcuts` wraps Electron's globalShortcut: it registers exactly as before and remembers what
 *   Windows answered (true / false) per accelerator. Every feature's registrar goes through it.
 * - `HotkeyRegistry` holds one report function per feature (`report`), each reading that feature's own
 *   settings and state. `overview()` asks them all and adds the registration answers and the conflicts
 *   (src/shared/hotkey-registry.ts).
 * - The `*Reports` functions below turn a feature's state into its report rows.
 * - hotkeyedit: a row given its feature's own setter (`set`) can be changed or cleared right in the list;
 *   `set(id, accelerator)` calls that setter (the feature's existing save path, with its own checks), so no
 *   hotkey is stored twice.
 */
import { globalShortcut } from 'electron'
import {
  buildOverview,
  normalizeHotkey,
  type HotkeyOverview,
  type HotkeyReport,
  type RegistrationRecord
} from '../shared/hotkey-registry'
import { mainLanguage, t } from './i18n' // hotkeyedit
import { translate } from '../shared/i18n' // hotkeyedit
import { QUICK_OWN_IDS, type QuickOwnId, type QuickState } from '../shared/quick-actions'
import { digitAccelerators, type SboSnapshot } from '../shared/sboverlay'
import type { ScreenColorState } from '../shared/screen-color'
import { collectBindings, ownerKey, type HotkeyOwner } from '../shared/sound-hotkeys'
import type { CategoryPatch, SoundPatch, SoundsSettingsPatch, SoundsSnapshot } from '../shared/sounds'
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

  // pivottools: begin (every key a feature holds, so all of them can be released while VALORANT runs and taken back after)
  private readonly held = new Map<string, { accelerator: string; callback: () => void }>()
  private paused = false
  // pivottools: end

  register(accelerator: string, callback: () => void): boolean {
    this.held.set(normalizeHotkey(accelerator), { accelerator, callback }) // pivottools
    // pivottools: while paused the key is only remembered; it is registered when the pause ends
    if (this.paused) {
      this.records.set(normalizeHotkey(accelerator), { accelerator, ok: true, at: this.now() })
      return true
    }
    const ok = this.base().register(accelerator, callback)
    this.records.set(normalizeHotkey(accelerator), { accelerator, ok, at: this.now() })
    return ok
  }

  unregister(accelerator: string): void {
    this.held.delete(normalizeHotkey(accelerator)) // pivottools
    if (!this.paused) this.base().unregister(accelerator) // pivottools: nothing is registered while paused
    this.records.delete(normalizeHotkey(accelerator))
  }

  unregisterAll(): void {
    this.held.clear() // pivottools
    this.base().unregisterAll()
    this.records.clear()
  }

  // pivottools: begin
  /** Release every key with Windows (the features keep theirs; `resume` registers them again). */
  pause(): void {
    if (this.paused) return
    this.paused = true
    for (const h of this.held.values()) this.base().unregister(h.accelerator)
  }

  /** Register every held key again. Returns the keys Windows refused now. */
  resume(): string[] {
    if (!this.paused) return []
    this.paused = false
    const refused: string[] = []
    for (const [key, h] of this.held) {
      const ok = this.base().register(h.accelerator, h.callback)
      this.records.set(key, { accelerator: h.accelerator, ok, at: this.now() })
      if (!ok) refused.push(h.accelerator)
    }
    return refused
  }

  isPaused(): boolean {
    return this.paused
  }
  // pivottools: end

  list(): RegistrationRecord[] {
    return [...this.records.values()]
  }
}

/** The app's one recorder around Electron's globalShortcut (read lazily: tests never touch Electron). */
export const shortcuts = new RecordingShortcuts(() => globalShortcut)

/** hotkeyedit: the feature's own setter for one key; null turns the key off. */
export type HotkeySetter = (accelerator: string | null) => unknown

/** A report as a feature hands it in: with its setter when the key can be changed in the list. */
export type HotkeyEntry = HotkeyReport & { set?: HotkeySetter }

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
  private readonly sources = new Map<string, () => HotkeyEntry[]>()
  private readonly startedAt: number

  constructor(private readonly d: HotkeyRegistryDeps) {
    if (!d.safeMode && (d.simulatedTaken?.length ?? 0) > 0) throw new Error('Simulated taken hotkeys are for safe mode only.')
    this.startedAt = (d.now ?? Date.now)()
  }

  /** A feature reports its hotkeys: `list` reads its own settings each time the list is asked for. */
  report(source: string, list: () => HotkeyEntry[]): void {
    if (this.sources.has(source)) throw new Error(`Hotkey source reported twice: ${source}`)
    this.sources.set(source, list)
  }

  private entries(): HotkeyEntry[] {
    const entries: HotkeyEntry[] = []
    for (const [source, list] of this.sources) {
      let rows: HotkeyEntry[]
      try {
        rows = list()
      } catch (err) {
        throw new Error(`The hotkeys of "${source}" could not be read: ${(err as Error).message}`, { cause: err })
      }
      for (const r of rows) if ((r.edit === undefined) !== (r.set === undefined)) throw new Error(`Hotkey ${r.id}: "edit" and "set" must come together.`)
      // An empty setting is "no key": nothing to list.
      entries.push(...rows.filter((r) => r.accelerator.trim() !== ''))
    }
    return entries
  }

  overview(): HotkeyOverview {
    // The setters stay in the main process; the list that goes to the window has none.
    const reports: HotkeyReport[] = this.entries().map(({ set: _set, ...r }) => r)
    const simulated = (this.d.simulatedTaken ?? []).map((accelerator) => ({ accelerator, ok: false, at: this.startedAt }))
    return buildOverview(reports, [...this.d.records(), ...simulated], this.d.safeMode)
  }

  /**
   * hotkeyedit: new keys for one row (null = off), saved by the feature's own setter with its own checks. The
   * answer is the list read again, so a key Windows refused shows as taken at once.
   */
  async set(id: string, accelerator: string | null): Promise<HotkeyOverview> {
    const entry = this.entries().find((e) => e.id === id)
    if (!entry) throw new Error(t('hotkeys.err.unknown', { id }))
    const action = translate(mainLanguage(), entry.label, entry.labelVars)
    if (!entry.set || entry.edit === undefined) throw new Error(t('hotkeys.err.fixed', { action }))
    if (accelerator === null && entry.edit !== 'change-or-clear') throw new Error(t('hotkeys.err.noClear', { action }))
    await entry.set(accelerator)
    return this.overview()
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
export function coreReports(s: Settings, problems: HotkeyStatus, save?: (feature: 'overlay' | 'gamma' | 'crosshair', accelerator: string) => unknown): HotkeyEntry[] {
  // hotkeyedit: these settings always hold a key (the schema has no "off"), so they can be changed but not cleared.
  const editor = (feature: 'overlay' | 'gamma' | 'crosshair'): Pick<HotkeyEntry, 'edit' | 'set'> =>
    save
      ? {
          edit: 'change',
          set: (accelerator) => {
            if (accelerator === null) throw new Error(t('hotkeys.err.noClear', { action: t(`hotkeys.action.${feature}`) }))
            return save(feature, accelerator)
          }
        }
      : {}
  const row = (feature: 'overlay' | 'gamma' | 'crosshair', accelerator: string): HotkeyEntry => ({
    id: `${feature}.toggle`,
    feature,
    label: `hotkeys.action.${feature}`,
    accelerator,
    scope: 'global',
    enabled: true,
    problem: problems[feature],
    settingId: `p.settings.settings.settings.hotkeys.${feature}`,
    ...editor(feature)
  })
  return [row('overlay', s.overlay.hotkey), row('crosshair', s.crosshair.hotkey), row('gamma', s.gamma.hotkey)]
}

/** Quick actions: Start/stop Bypass, Restore boost, Microphone on/off (Settings › Hotkeys). */
export function quickReports(q: QuickState, setHotkey?: (id: QuickOwnId, accelerator: string | null) => unknown): HotkeyEntry[] {
  return QUICK_OWN_IDS.flatMap((id) => {
    const accelerator = q.file.hotkeys[id]
    if (accelerator === null) return []
    const editor: Pick<HotkeyEntry, 'edit' | 'set'> = setHotkey ? { edit: 'change-or-clear', set: (a) => setHotkey(id, a) } : {}
    return [{ id: `quick.${id}`, feature: 'quick', label: `hotkeys.action.quick.${id}`, accelerator, scope: 'global', enabled: true, problem: q.problems[id], settingId: 'settings.hotkeys', ...editor } satisfies HotkeyEntry]
  })
}

/** hotkeyedit: the sound service's own setters (sounds:update, sounds:categoryUpdate, sounds:settings). */
export interface SoundsHotkeySetters {
  updateSound(id: string, patch: SoundPatch): unknown
  updateCategory(id: string, patch: CategoryPatch): unknown
  updateSettings(patch: SoundsSettingsPatch): unknown
}

/** hotkeyedit: one sound hotkey through the setter its own editor uses. */
export function setSoundHotkey(svc: SoundsHotkeySetters, owner: HotkeyOwner, accelerator: string | null): unknown {
  switch (owner.kind) {
    case 'stop-all':
      return svc.updateSettings({ stopAllHotkey: accelerator })
    case 'sound':
      return svc.updateSound(owner.id, { hotkey: accelerator })
    case 'category-next':
      return svc.updateCategory(owner.id, { nextHotkey: accelerator })
    case 'category-random':
      return svc.updateCategory(owner.id, { randomHotkey: accelerator })
  }
}

/** Sounds: Stop all, each sound, each category's next / random (Audio › Hotkeys). */
export function soundsReports(snap: SoundsSnapshot, svc?: SoundsHotkeySetters): HotkeyEntry[] {
  const file = snap.file
  const enabled = file.settings.hotkeysEnabled
  return collectBindings(file).map((b): HotkeyEntry => {
    const key = ownerKey(b.owner)
    const owner = b.owner
    const editor: Pick<HotkeyEntry, 'edit' | 'set'> = svc ? { edit: 'change-or-clear', set: (a) => setSoundHotkey(svc, owner, a) } : {}
    const base = { id: `sounds.${key}`, feature: 'sounds' as const, accelerator: b.accelerator, scope: 'global' as const, enabled, problem: snap.hotkeyProblems[key] ?? null, ...editor }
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

/** hotkeyedit: a key whose setting may be empty (null = off). */
export function clearable(set: HotkeySetter | undefined): Pick<HotkeyEntry, 'edit' | 'set'> {
  return set ? { edit: 'change-or-clear', set } : {}
}

/** Voice commands: the push-to-listen key (Settings › Voice commands; Advanced). */
export function voiceReports(v: VoiceState, setPushKey?: HotkeySetter): HotkeyEntry[] {
  const f = v.file
  if (f.pushKey === null) return []
  return [{ id: 'voice.push', feature: 'voice', label: 'hotkeys.action.voicePush', accelerator: f.pushKey, scope: 'global', enabled: f.enabled && f.mode === 'push', problem: v.keyProblem, settingId: 'hotkeys.voice.key', ...clearable(setPushKey) }]
}

/** Screen: the picture filter's on/off key. */
export function screenReports(s: ScreenColorState, setHotkey?: HotkeySetter): HotkeyEntry[] {
  const k = s.file.hotkey
  if (k === null) return []
  return [{ id: 'screen.filter', feature: 'screen', label: 'hotkeys.action.screenFilter', accelerator: k, scope: 'global', enabled: true, problem: s.hotkeyProblem, settingId: 'p.display.screencolor.screen.filter.hotkey', ...clearable(setHotkey) }]
}

/** Voice changer: start/stop (default Ctrl+Shift+F6). */
export function voiceFxReports(s: VoiceFxSnapshot, setHotkey?: HotkeySetter): HotkeyEntry[] {
  const k = s.file.hotkey
  if (k === null) return []
  return [{ id: 'voicefx.toggle', feature: 'voicefx', label: 'hotkeys.action.voicefx', accelerator: k, scope: 'global', enabled: true, problem: s.hotkeyProblem, settingId: 'p.sound.audio.voicefx.audio.vfx.key.field', ...clearable(setHotkey) }]
}

/** Soundboard overlay: the hold key, and the pads' number keys it takes while it is held. */
export function sboReports(s: SboSnapshot, setHotkey?: HotkeySetter): HotkeyEntry[] {
  const k = s.file.hotkey
  if (k === null) return []
  const digits = digitAccelerators(k, s.pads.length).map((d) => d.accelerator)
  return [{ id: 'sboverlay.hold', feature: 'sboverlay', label: 'hotkeys.action.sboHold', accelerator: k, scope: 'global', enabled: s.file.enabled, problem: s.hotkeyProblem, settingId: 'sboverlay.key', alsoUses: digits, ...clearable(setHotkey) }]
}

// obs: begin
/** OBS: "Save the last N seconds" (Settings › OBS; the replay buffer must run in OBS). */
export function obsReports(s: ObsState, setHotkey?: HotkeySetter): HotkeyEntry[] {
  const k = s.file.clipHotkey
  if (k === null) return []
  return [{ id: 'obs.clip', feature: 'obs', label: 'hotkeys.action.obsClip', accelerator: k, scope: 'global', enabled: true, problem: s.hotkeyProblem, settingId: 'obs.clip', ...clearable(setHotkey) }]
}
// obs: end

/** Keys inside Vizor's window (components/SearchBar.tsx: Ctrl+K focuses the search). */
export function appReports(): HotkeyReport[] {
  return [{ id: 'app.search', feature: 'app', label: 'hotkeys.action.search', accelerator: 'CommandOrControl+K', scope: 'app', enabled: true, problem: null, settingId: null }]
}
