/**
 * hotkeyedit: changing keys right in Settings › All keyboard shortcuts. `hotkeys:set` goes to the owning
 * feature's own setter (src/main/hotkey-registry.ts), the conflict check before saving reuses the list's own
 * detection (previewKey in src/shared/hotkey-registry.ts), Clear turns a key off, and a key Windows refuses
 * shows as taken in the answer at once.
 */
import { describe, expect, it, vi } from 'vitest'
import { buildOverview, previewKey, type HotkeyReport } from '../src/shared/hotkey-registry'
import {
  appReports,
  coreReports,
  HotkeyRegistry,
  quickReports,
  RecordingShortcuts,
  sboReports,
  screenReports,
  setSoundHotkey,
  soundsReports,
  voiceFxReports,
  voiceReports,
  type HotkeyEntry,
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

const settings = { overlay: { hotkey: 'Alt+O' }, gamma: { hotkey: 'CommandOrControl+Alt+G' }, crosshair: { hotkey: 'Alt+X' } } as unknown as Settings
const quick = { file: { hotkeys: { bypass: 'Ctrl+Alt+B', 'boost-restore': null, mic: 'Ctrl+Alt+M' } }, problems: { bypass: null, 'boost-restore': null, mic: null } } as unknown as QuickState
const sounds = {
  file: {
    settings: { hotkeysEnabled: true, stopAllHotkey: 'Ctrl+Alt+0' },
    sounds: [{ id: 's1', name: 'Airhorn', hotkey: 'Ctrl+Alt+1' }],
    categories: [{ id: 'c1', name: 'Memes', nextHotkey: 'Ctrl+Alt+N', randomHotkey: 'Ctrl+Alt+R' }]
  },
  hotkeyProblems: {}
} as unknown as SoundsSnapshot
const voice = { file: { enabled: true, mode: 'push', pushKey: 'Ctrl+Alt+V' }, keyProblem: null } as unknown as VoiceState
const screen = { file: { hotkey: 'Ctrl+Alt+F' }, hotkeyProblem: null } as unknown as ScreenColorState
const vfx = { file: { hotkey: 'CommandOrControl+Shift+F6' }, hotkeyProblem: null } as unknown as VoiceFxSnapshot
const sbo = { file: { enabled: true, hotkey: 'CommandOrControl+Shift+Q' }, hotkeyProblem: null, pads: [{}, {}] } as unknown as SboSnapshot

/** Every feature with a spy for its own setter, as app.ts wires them. */
function wired() {
  const spies = { core: vi.fn(), quick: vi.fn(), voice: vi.fn(), screen: vi.fn(), voicefx: vi.fn(), sbo: vi.fn() }
  const soundSvc = { updateSound: vi.fn(), updateCategory: vi.fn(), updateSettings: vi.fn() }
  const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
  reg.report('core', () => coreReports(settings, { overlay: null, gamma: null, crosshair: null }, spies.core))
  reg.report('quick', () => quickReports(quick, spies.quick))
  reg.report('sounds', () => soundsReports(sounds, soundSvc))
  reg.report('voice', () => voiceReports(voice, spies.voice))
  reg.report('screen', () => screenReports(screen, spies.screen))
  reg.report('voicefx', () => voiceFxReports(vfx, spies.voicefx))
  reg.report('sboverlay', () => sboReports(sbo, spies.sbo))
  reg.report('app', () => appReports())
  return { reg, spies, soundSvc }
}

describe('hotkeys:set reaches the owning feature’s own setter', () => {
  it('dispatches each row to its feature', async () => {
    const { reg, spies, soundSvc } = wired()
    await reg.set('overlay.toggle', 'Alt+P')
    await reg.set('gamma.toggle', 'Alt+G')
    await reg.set('crosshair.toggle', 'Alt+C')
    expect(spies.core.mock.calls).toEqual([
      ['overlay', 'Alt+P'],
      ['gamma', 'Alt+G'],
      ['crosshair', 'Alt+C']
    ])
    await reg.set('quick.mic', 'Ctrl+Alt+J')
    expect(spies.quick).toHaveBeenCalledWith('mic', 'Ctrl+Alt+J')
    await reg.set('voice.push', 'Ctrl+Alt+K')
    expect(spies.voice).toHaveBeenCalledWith('Ctrl+Alt+K')
    await reg.set('screen.filter', 'Ctrl+Alt+L')
    expect(spies.screen).toHaveBeenCalledWith('Ctrl+Alt+L')
    await reg.set('voicefx.toggle', 'Ctrl+Alt+F7')
    expect(spies.voicefx).toHaveBeenCalledWith('Ctrl+Alt+F7')
    await reg.set('sboverlay.hold', 'Ctrl+Shift+W')
    expect(spies.sbo).toHaveBeenCalledWith('Ctrl+Shift+W')

    await reg.set('sounds.stop-all', 'Ctrl+Alt+9')
    expect(soundSvc.updateSettings).toHaveBeenCalledWith({ stopAllHotkey: 'Ctrl+Alt+9' })
    await reg.set('sounds.sound:s1', 'Ctrl+Alt+2')
    expect(soundSvc.updateSound).toHaveBeenCalledWith('s1', { hotkey: 'Ctrl+Alt+2' })
    await reg.set('sounds.category-next:c1', 'Ctrl+Alt+3')
    expect(soundSvc.updateCategory).toHaveBeenCalledWith('c1', { nextHotkey: 'Ctrl+Alt+3' })
    await reg.set('sounds.category-random:c1', 'Ctrl+Alt+4')
    expect(soundSvc.updateCategory).toHaveBeenCalledWith('c1', { randomHotkey: 'Ctrl+Alt+4' })
  })

  it('setSoundHotkey uses the setter the sound editors use', () => {
    const svc = { updateSound: vi.fn(), updateCategory: vi.fn(), updateSettings: vi.fn() }
    setSoundHotkey(svc, { kind: 'sound', id: 'x' }, null)
    expect(svc.updateSound).toHaveBeenCalledWith('x', { hotkey: null })
    expect(svc.updateCategory).not.toHaveBeenCalled()
    expect(svc.updateSettings).not.toHaveBeenCalled()
  })

  it('a setter’s refusal reaches the caller unchanged', async () => {
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    reg.report('voice', () =>
      voiceReports(voice, () => {
        throw new Error('Ctrl+Alt+C is already used by Copy.')
      })
    )
    await expect(reg.set('voice.push', 'Ctrl+Alt+C')).rejects.toThrow('Ctrl+Alt+C is already used by Copy.')
  })

  it('the list says which rows can be changed or cleared, and never carries a setter', () => {
    const { reg } = wired()
    const rows = reg.overview().rows
    const edit = Object.fromEntries(rows.map((r) => [r.id, r.edit ?? 'fixed']))
    expect(edit).toMatchObject({ 'overlay.toggle': 'change', 'quick.mic': 'change-or-clear', 'sounds.sound:s1': 'change-or-clear', 'voice.push': 'change-or-clear', 'sboverlay.hold': 'change-or-clear', 'app.search': 'fixed' })
    for (const r of rows) expect('set' in r).toBe(false)
  })

  it('without a setter, a report stays read-only (the reports work as before)', () => {
    expect(voiceReports(voice)[0]?.edit).toBeUndefined()
    expect(coreReports(settings, { overlay: null, gamma: null, crosshair: null })[0]?.edit).toBeUndefined()
  })

  it('refuses an "edit" without a setter', () => {
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    reg.report('bad', () => [{ id: 'x', feature: 'overlay', label: 'hotkeys.action.overlay', accelerator: 'Alt+O', scope: 'global', enabled: true, problem: null, settingId: null, edit: 'change' } satisfies HotkeyEntry])
    expect(() => reg.overview()).toThrow(/"edit" and "set"/)
  })
})

describe('Clear', () => {
  it('passes null to the feature, which turns the key off', async () => {
    const { reg, spies, soundSvc } = wired()
    await reg.set('quick.bypass', null)
    expect(spies.quick).toHaveBeenCalledWith('bypass', null)
    await reg.set('sounds.category-next:c1', null)
    expect(soundSvc.updateCategory).toHaveBeenCalledWith('c1', { nextHotkey: null })
  })

  it('a key that must always be set cannot be cleared; a fixed or unknown key cannot be changed', async () => {
    const { reg, spies } = wired()
    await expect(reg.set('overlay.toggle', null)).rejects.toThrow(/always needs a key/)
    expect(spies.core).not.toHaveBeenCalled()
    await expect(reg.set('app.search', 'Ctrl+J')).rejects.toThrow(/fixed/)
    await expect(reg.set('nope', 'Ctrl+J')).rejects.toThrow(/nope/)
  })
})

describe('the check before saving', () => {
  const r = (over: Partial<HotkeyReport> & Pick<HotkeyReport, 'id' | 'accelerator'>): HotkeyReport => ({ feature: 'overlay', label: 'hotkeys.action.overlay', scope: 'global', enabled: true, problem: null, settingId: null, ...over })

  it('finds another Vizor action on the new keys, whatever the spelling, but not the row itself', () => {
    const rows = buildOverview([r({ id: 'a', accelerator: 'Alt+O' }), r({ id: 'b', accelerator: 'CommandOrControl+Alt+B' })], [], false).rows
    expect(previewKey(rows, 'a', 'Ctrl+Alt+b')).toEqual({ clashes: ['b'], known: null })
    expect(previewKey(rows, 'a', 'Alt+O')).toEqual({ clashes: [], known: null })
  })

  it('finds a clash with keys another action holds while it runs (the overlay’s number keys)', () => {
    const rows = buildOverview([r({ id: 'a', accelerator: 'Alt+O' }), r({ id: 'sbo', accelerator: 'Ctrl+Shift+Q', alsoUses: ['Ctrl+Shift+1'] })], [], false).rows
    expect(previewKey(rows, 'a', 'Ctrl+Shift+1').clashes).toEqual(['sbo'])
  })

  it('a feature that is off does not clash; the edited row is checked even when its feature is off', () => {
    const rows = buildOverview([r({ id: 'a', accelerator: 'Alt+O', enabled: false }), r({ id: 'b', accelerator: 'Alt+B' }), r({ id: 'c', accelerator: 'Alt+C', enabled: false })], [], false).rows
    expect(previewKey(rows, 'a', 'Alt+B').clashes).toEqual(['b'])
    expect(previewKey(rows, 'a', 'Alt+C').clashes).toEqual([])
    expect(previewKey(rows, 'a', 'Ctrl+Shift+S').known).toBe('saveAs')
  })

  it('names a well-known Windows or app combination (a warning, not a clash)', () => {
    const rows = buildOverview([r({ id: 'a', accelerator: 'Alt+O' })], [], false).rows
    expect(previewKey(rows, 'a', 'Alt+Z')).toEqual({ clashes: [], known: 'nvidiaOverlay' })
  })

  it('an unknown row is an error', () => {
    expect(() => previewKey([], 'a', 'Alt+Z')).toThrow(/a/)
  })

  it('"use it anyway": clearing the other first lets the feature take the keys', async () => {
    const keys: Record<string, string | null> = { a: 'Alt+O', b: 'Alt+B' }
    const others = (id: string): string[] => Object.entries(keys).flatMap(([k, v]) => (k !== id && v ? [v] : []))
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    for (const id of ['a', 'b']) {
      reg.report(id, () => {
        const k = keys[id]
        if (!k) return []
        return [
          {
            ...r({ id, accelerator: k }),
            edit: 'change-or-clear',
            set: (accel) => {
              // A feature's own setter refuses keys another feature holds, like the real ones do.
              if (accel && others(id).includes(accel)) throw new Error(`${accel} is taken`)
              keys[id] = accel
            }
          }
        ]
      })
    }
    const p = previewKey(reg.overview().rows, 'a', 'Alt+B')
    expect(p.clashes).toEqual(['b'])
    await expect(reg.set('a', 'Alt+B')).rejects.toThrow('taken')
    for (const id of p.clashes) await reg.set(id, null)
    const after = await reg.set('a', 'Alt+B')
    expect(after.rows.map((x) => [x.id, x.accelerator])).toEqual([['a', 'Alt+B']])
  })
})

describe('a key Windows refuses', () => {
  it('shows as "failed" (Taken) in the answer to the save', async () => {
    const held = new Set<string>()
    const backend: ShortcutBackend = {
      register: (a) => {
        if (a === 'Ctrl+Alt+T') return false
        held.add(a)
        return true
      },
      unregister: (a) => void held.delete(a),
      unregisterAll: () => held.clear()
    }
    const shortcuts = new RecordingShortcuts(() => backend, () => 1)
    let key: string | null = 'Ctrl+Alt+F'
    const reg = new HotkeyRegistry({ records: () => shortcuts.list(), safeMode: false })
    const setter = (accel: string | null): void => {
      // The screen filter's applyKey: unregister the old key, register the new one.
      if (key) shortcuts.unregister(key)
      key = accel
      if (accel) shortcuts.register(accel, () => undefined)
    }
    setter('Ctrl+Alt+F')
    reg.report('screen', () => screenReports({ ...screen, file: { hotkey: key } } as ScreenColorState, setter))
    expect(reg.overview().rows[0]?.registration).toBe('registered')
    const after = await reg.set('screen.filter', 'Ctrl+Alt+T')
    expect(after.rows[0]?.registration).toBe('failed')
    expect(after.rows[0]?.conflicts).toContainEqual({ kind: 'taken' })
  })
})

describe('texts', () => {
  it('every edit text exists in English and Turkish', () => {
    const en = allKeys('en')
    const tr = allKeys('tr')
    const mine = en.filter((k) => k.startsWith('hotkeys.edit.') || k.startsWith('hotkeys.err.'))
    expect(mine.length).toBeGreaterThan(10)
    for (const k of mine) expect(tr).toContain(k)
  })
})
