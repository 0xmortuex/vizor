/**
 * hotkeys: the one list of every Vizor hotkey (src/shared/hotkey-registry.ts, src/main/hotkey-registry.ts):
 * collecting the features' reports, normalising accelerators, conflict detection, failed registrations,
 * and that every Change button points at a setting the search knows.
 */
import { describe, expect, it } from 'vitest'
import { buildOverview, groupByFeature, keyCaps, knownCombo, normalizeHotkey, type HotkeyReport } from '../src/shared/hotkey-registry'
import {
  appReports,
  coreReports,
  HotkeyRegistry,
  parseSimulatedTaken,
  quickReports,
  RecordingShortcuts,
  sboReports,
  screenReports,
  soundsReports,
  voiceFxReports,
  voiceReports,
  type ShortcutBackend
} from '../src/main/hotkey-registry'
import { allKeys } from '../src/shared/i18n'
import type { QuickState } from '../src/shared/quick-actions'
import type { SboSnapshot } from '../src/shared/sboverlay'
import type { ScreenColorState } from '../src/shared/screen-color'
import type { Settings } from '../src/shared/schemas'
import type { SoundsSnapshot } from '../src/shared/sounds'
import type { VoiceState } from '../src/shared/voice'
import type { VoiceFxSnapshot } from '../src/shared/voicefx'

const report = (over: Partial<HotkeyReport> & Pick<HotkeyReport, 'id' | 'accelerator'>): HotkeyReport => ({
  feature: 'overlay',
  label: 'hotkeys.action.overlay',
  scope: 'global',
  enabled: true,
  problem: null,
  settingId: null,
  ...over
})

function fakeBackend(taken: string[] = []): ShortcutBackend & { held: Set<string> } {
  const held = new Set<string>()
  return {
    held,
    register: (a) => {
      if (taken.includes(a)) return false
      held.add(a)
      return true
    },
    unregister: (a) => void held.delete(a),
    unregisterAll: () => held.clear()
  }
}

// ---- states the features would report (only the fields the reports read) ----------------------------

const settings = { overlay: { hotkey: 'Alt+O' }, gamma: { hotkey: 'CommandOrControl+Alt+G' }, crosshair: { hotkey: 'Alt+X' } } as unknown as Settings
const quick = { file: { hotkeys: { bypass: 'Ctrl+Alt+B', 'boost-restore': null, mic: 'Ctrl+Alt+M' } }, problems: { bypass: null, 'boost-restore': null, mic: 'Ctrl+Alt+M is already taken by another app.' } } as unknown as QuickState
const sounds = {
  file: {
    settings: { hotkeysEnabled: true, stopAllHotkey: 'Ctrl+Alt+0' },
    sounds: [{ id: 's1', name: 'Airhorn', hotkey: 'Ctrl+Alt+1' }, { id: 's2', name: 'Quiet', hotkey: null }],
    categories: [{ id: 'c1', name: 'Memes', nextHotkey: 'Ctrl+Alt+N', randomHotkey: null }]
  },
  hotkeyProblems: { 'stop-all': null, 'sound:s1': null, 'category-next:c1': null }
} as unknown as SoundsSnapshot
const voice = { file: { enabled: true, mode: 'push', pushKey: 'Ctrl+Alt+V' }, keyProblem: null } as unknown as VoiceState
const screen = { file: { hotkey: 'Ctrl+Alt+F' }, hotkeyProblem: null } as unknown as ScreenColorState
const vfx = { file: { hotkey: 'CommandOrControl+Shift+F6' }, hotkeyProblem: null } as unknown as VoiceFxSnapshot
const sbo = { file: { enabled: true, hotkey: 'CommandOrControl+Shift+S' }, hotkeyProblem: null, pads: [{}, {}, {}] } as unknown as SboSnapshot

function allReports(): HotkeyReport[] {
  return [
    ...coreReports(settings, { overlay: null, gamma: null, crosshair: null }),
    ...quickReports(quick),
    ...soundsReports(sounds),
    ...voiceReports(voice),
    ...screenReports(screen),
    ...voiceFxReports(vfx),
    ...sboReports(sbo),
    ...appReports()
  ]
}

describe('normalising', () => {
  it('ignores case, modifier order and the Ctrl spellings', () => {
    expect(normalizeHotkey('shift+control+s')).toBe('Ctrl+Shift+S')
    expect(normalizeHotkey('CommandOrControl+Shift+S')).toBe('Ctrl+Shift+S')
    expect(normalizeHotkey('Shift+CmdOrCtrl+s')).toBe('Ctrl+Shift+S')
    expect(normalizeHotkey('Ctrl+Shift+Escape')).toBe(normalizeHotkey('control+shift+esc'))
  })

  it('draws key caps', () => {
    expect(keyCaps('CommandOrControl+Shift+F6')).toEqual(['Ctrl', 'Shift', 'F6'])
    expect(keyCaps('Super+G')).toEqual(['Win', 'G'])
    expect(keyCaps('Ctrl+Shift+Escape')).toEqual(['Ctrl', 'Shift', 'Esc'])
  })
})

describe('collecting the reports', () => {
  it('lists every feature’s keys, one row each', () => {
    const rows = allReports()
    expect(rows.map((r) => r.id)).toEqual([
      'overlay.toggle',
      'crosshair.toggle',
      'gamma.toggle',
      'quick.bypass',
      'quick.mic',
      'sounds.stop-all',
      'sounds.sound:s1',
      'sounds.category-next:c1',
      'voice.push',
      'screen.filter',
      'voicefx.toggle',
      'sboverlay.hold',
      'app.search'
    ])
    expect(rows.find((r) => r.id === 'sounds.sound:s1')?.labelVars).toEqual({ name: 'Airhorn' })
    expect(rows.find((r) => r.id === 'quick.mic')?.problem).toMatch(/taken/)
    expect(rows.find((r) => r.id === 'app.search')?.scope).toBe('app')
  })

  it('the soundboard overlay also holds its pads’ number keys', () => {
    expect(sboReports(sbo)[0]?.alsoUses?.map(normalizeHotkey)).toEqual(['Ctrl+Shift+1', 'Ctrl+Shift+2', 'Ctrl+Shift+3'])
  })

  it('a feature that is off still lists its key, as off', () => {
    const off = voiceReports({ ...voice, file: { ...voice.file, enabled: false } } as VoiceState)
    expect(off[0]?.enabled).toBe(false)
    const o = buildOverview(off, [], false)
    expect(o.rows[0]?.registration).toBe('off')
    expect(o.rows[0]?.conflicts).toEqual([])
  })

  it('the registry asks each source every time and leaves out empty keys', () => {
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    let key = 'Alt+O'
    reg.report('a', () => [report({ id: 'a', accelerator: key })])
    reg.report('b', () => [report({ id: 'b', accelerator: '' })])
    expect(reg.overview().rows.map((r) => r.normalized)).toEqual(['Alt+O'])
    key = 'Alt+P'
    expect(reg.overview().rows.map((r) => r.normalized)).toEqual(['Alt+P'])
  })

  it('refuses a source reported twice and an id reported twice', () => {
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    reg.report('a', () => [report({ id: 'x', accelerator: 'Alt+O' })])
    expect(() => reg.report('a', () => [])).toThrow(/twice/)
    reg.report('b', () => [report({ id: 'x', accelerator: 'Alt+P' })])
    expect(() => reg.overview()).toThrow(/x/)
  })

  it('names the source whose state could not be read', () => {
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    reg.report('sounds', () => {
      throw new Error('sounds.json is broken')
    })
    expect(() => reg.overview()).toThrow(/"sounds".*sounds.json is broken/)
  })

  it('every Change button points at a setting the search knows, with an anchor', async () => {
    await import('../src/renderer/src/search/entries')
    await Promise.all([
      import('../src/renderer/src/search/entries-play'),
      import('../src/renderer/src/search/entries-perf'),
      import('../src/renderer/src/search/entries-display'),
      import('../src/renderer/src/search/entries-sound'),
      import('../src/renderer/src/search/entries-devices'),
      import('../src/renderer/src/search/entries-settings')
    ])
    const defs = (await import('../src/renderer/src/search/registry')).registeredSearch()
    for (const r of allReports()) {
      if (r.settingId === null) continue
      const d = defs.find((x) => x.id === r.settingId)
      expect(d?.kind, r.settingId).toBe('setting')
      expect(d && d.kind === 'setting' ? d.anchor : undefined, r.settingId).toBeTruthy()
    }
    expect(defs.find((d) => d.id === 'hotkeys.overview')).toBeTruthy()
  })

  it('every action label and feature name exists in English and Turkish', () => {
    const en = new Set(allKeys('en'))
    const tr = new Set(allKeys('tr'))
    for (const r of allReports()) {
      for (const k of [r.label, `hotkeys.feature.${r.feature}`]) {
        expect(en.has(k as never), k).toBe(true)
        expect(tr.has(k as never), k).toBe(true)
      }
    }
    for (const k of ['hotkeys.action.quick.boost-restore', 'hotkeys.action.categoryRandom']) {
      expect(en.has(k as never), k).toBe(true)
      expect(tr.has(k as never), k).toBe(true)
    }
  })
})

describe('conflicts', () => {
  it('finds two Vizor actions on the same keys, whatever the spelling', () => {
    const o = buildOverview(
      [report({ id: 'a', accelerator: 'CommandOrControl+Shift+K' }), report({ id: 'b', accelerator: 'shift+control+k' }), report({ id: 'c', accelerator: 'Ctrl+Shift+L' })],
      [],
      false
    )
    expect(o.rows.find((r) => r.id === 'a')?.conflicts).toEqual([{ kind: 'duplicate', with: ['b'] }])
    expect(o.rows.find((r) => r.id === 'b')?.conflicts).toEqual([{ kind: 'duplicate', with: ['a'] }])
    expect(o.rows.find((r) => r.id === 'c')?.conflicts).toEqual([])
    expect(o.conflictCount).toBe(2)
  })

  it('a feature that is off does not clash', () => {
    const o = buildOverview([report({ id: 'a', accelerator: 'Alt+K' }), report({ id: 'b', accelerator: 'Alt+K', enabled: false })], [], false)
    expect(o.conflictCount).toBe(0)
  })

  it('the overlay’s number keys clash with a sound on one of them', () => {
    const rows = [...sboReports(sbo), report({ id: 'snd', accelerator: 'Ctrl+Shift+2' })]
    const o = buildOverview(rows, [], false)
    expect(o.rows.find((r) => r.id === 'snd')?.conflicts).toContainEqual({ kind: 'duplicate', with: ['sboverlay.hold'] })
  })

  it('an in-app key and a global key on the same keys clash', () => {
    const o = buildOverview([...appReports(), report({ id: 'g', accelerator: 'Ctrl+K' })], [], false)
    expect(o.rows.find((r) => r.id === 'app.search')?.conflicts).toEqual([{ kind: 'duplicate', with: ['g'] }])
  })

  it('names well-known Windows and app combinations, for global keys only', () => {
    expect(knownCombo('CommandOrControl+Shift+S')).toBe('saveAs')
    expect(knownCombo('control+shift+escape')).toBe('taskManager')
    expect(knownCombo('Alt+Tab')).toBe('altTab')
    expect(knownCombo('Super+Shift+S')).toBe('winKey')
    expect(knownCombo('Alt+Z')).toBe('nvidiaOverlay')
    expect(knownCombo('Shift+Tab')).toBe('steamOverlay')
    expect(knownCombo('Ctrl+Shift+M')).toBe('discordMute')
    expect(knownCombo('Ctrl+Alt+F6')).toBeNull()
    const o = buildOverview([report({ id: 'g', accelerator: 'Ctrl+Shift+S' }), report({ id: 'i', accelerator: 'Ctrl+Shift+S', scope: 'app', enabled: false })], [], false)
    expect(o.rows.find((r) => r.id === 'g')?.conflicts).toEqual([{ kind: 'known', combo: 'saveAs' }])
    expect(o.rows.find((r) => r.id === 'i')?.conflicts).toEqual([])
  })

  it('every well-known combination has its words in both languages', async () => {
    const { KNOWN_COMBOS } = await import('../src/shared/hotkey-registry')
    const en = new Set(allKeys('en'))
    const tr = new Set(allKeys('tr'))
    for (const c of KNOWN_COMBOS) {
      expect(en.has(`hotkeys.known.${c.id}` as never), c.id).toBe(true)
      expect(tr.has(`hotkeys.known.${c.id}` as never), c.id).toBe(true)
    }
  })
})

describe('registration results', () => {
  it('records what Windows answered, and forgets what was unregistered', () => {
    const base = fakeBackend(['Ctrl+Alt+M'])
    const rec = new RecordingShortcuts(() => base, () => 42)
    expect(rec.register('Ctrl+Alt+B', () => {})).toBe(true)
    expect(rec.register('Ctrl+Alt+M', () => {})).toBe(false)
    expect(rec.list()).toEqual([
      { accelerator: 'Ctrl+Alt+B', ok: true, at: 42 },
      { accelerator: 'Ctrl+Alt+M', ok: false, at: 42 }
    ])
    rec.unregister('ctrl+alt+b')
    expect(base.held.has('Ctrl+Alt+B')).toBe(true) // the base got exactly what the feature passed
    rec.unregister('Ctrl+Alt+B')
    expect(base.held.has('Ctrl+Alt+B')).toBe(false)
    expect(rec.list().map((r) => r.accelerator)).toEqual(['Ctrl+Alt+M'])
    rec.unregisterAll()
    expect(rec.list()).toEqual([])
  })

  it('a key Windows refused is "failed" with a taken conflict; a working one is "registered"', () => {
    const base = fakeBackend(['Ctrl+Alt+M'])
    const rec = new RecordingShortcuts(() => base)
    rec.register('Ctrl+Alt+B', () => {})
    rec.register('Ctrl+Alt+M', () => {})
    const reg = new HotkeyRegistry({ records: () => rec.list(), safeMode: false })
    reg.report('quick', () => quickReports(quick))
    const rows = reg.overview().rows
    expect(rows.find((r) => r.id === 'quick.bypass')?.registration).toBe('registered')
    const mic = rows.find((r) => r.id === 'quick.mic')
    expect(mic?.registration).toBe('failed')
    expect(mic?.conflicts).toEqual([{ kind: 'taken' }])
  })

  it('a key the feature did not register (a clash) is "blocked", not "registered" through the other owner', () => {
    const o = buildOverview(
      [report({ id: 'first', accelerator: 'Alt+K' }), report({ id: 'second', accelerator: 'alt+k', problem: 'Alt + K is already used by the overlay hotkey.' })],
      [{ accelerator: 'Alt+K', ok: true, at: 1 }],
      false
    )
    expect(o.rows.map((r) => r.registration)).toEqual(['registered', 'blocked'])
  })

  it('in safe mode nothing is registered; a simulated refusal still shows', () => {
    expect(() => new HotkeyRegistry({ records: () => [], safeMode: false, simulatedTaken: ['F9'] })).toThrow(/safe mode/)
    const reg = new HotkeyRegistry({ records: () => [], safeMode: true, simulatedTaken: parseSimulatedTaken(' Ctrl+Alt+F , ') })
    reg.report('screen', () => screenReports(screen))
    reg.report('voicefx', () => voiceFxReports(vfx))
    const o = reg.overview()
    expect(o.safeMode).toBe(true)
    expect(o.rows.map((r) => r.registration)).toEqual(['failed', 'safe-mode'])
    expect(o.rows[0]?.conflicts).toEqual([{ kind: 'taken' }])
  })

  it('groups the rows by feature in a fixed order', () => {
    const o = buildOverview(allReports(), [], false)
    expect(groupByFeature(o.rows).map((g) => g.feature)).toEqual(['overlay', 'crosshair', 'gamma', 'screen', 'quick', 'sounds', 'sboverlay', 'voicefx', 'voice', 'app'])
  })
})
