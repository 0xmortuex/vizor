/**
 * corekeys: the overlay, gamma and crosshair hotkeys are checked against Vizor's other keys when saved
 * (coreHotkeyRefusal, run by settings:update), and the "All keyboard shortcuts" preview works out the
 * soundboard overlay's number keys again for its new hold key (previewKey).
 */
import { describe, expect, it } from 'vitest'
import { coreHotkeyRefusal } from '../src/shared/core-hotkeys'
import { buildOverview, previewKey, SBO_HOLD_ID, type HotkeyReport } from '../src/shared/hotkey-registry'
import { coreReports, HotkeyRegistry, sboReports } from '../src/main/hotkey-registry'
import { i18nFor } from '../src/shared/i18n'
import type { AppHotkey } from '../src/shared/sound-hotkeys'
import type { SboSnapshot } from '../src/shared/sboverlay'
import type { Settings } from '../src/shared/schemas'

const en = i18nFor('en').t
const tr = i18nFor('tr').t

type Core = Pick<Settings, 'overlay' | 'gamma' | 'crosshair'>
const core = (overlay: string, gamma: string, crosshair: string): Core => ({ overlay: { hotkey: overlay }, gamma: { hotkey: gamma }, crosshair: { hotkey: crosshair } }) as unknown as Core
const before = core('CommandOrControl+Shift+O', 'CommandOrControl+Shift+G', 'CommandOrControl+Shift+X')
const others: AppHotkey[] = [
  { name: 'the "Bypass" quick action', accelerator: 'Ctrl+Alt+B' },
  { name: 'the soundboard overlay hold key', accelerator: 'CommandOrControl+Shift+S' },
  { name: "the soundboard overlay's pad keys (while its hold key is held)", accelerator: 'Ctrl+Shift+1' },
  { name: "the quick panel's arrow, Enter and Esc keys (while it is open)", accelerator: 'Escape' },
  { name: 'the OBS clip key', accelerator: 'Alt+F10' }
]

describe('coreHotkeyRefusal', () => {
  it('refuses a key another Vizor action uses, whatever the spelling, with the plain sentence', () => {
    expect(coreHotkeyRefusal(before, { ...before, overlay: { ...before.overlay, hotkey: 'control+alt+b' } }, others, en)).toBe('Ctrl + Alt + B is already used by the "Bypass" quick action.')
    expect(coreHotkeyRefusal(before, { ...before, gamma: { ...before.gamma, hotkey: 'Alt+F10' } }, others, en)).toBe('Alt + F10 is already used by the OBS clip key.')
  })

  it('counts the soundboard overlay number keys and the open quick panel keys', () => {
    expect(coreHotkeyRefusal(before, { ...before, crosshair: { ...before.crosshair, hotkey: 'CommandOrControl+Shift+1' } }, others, en)).toMatch(/pad keys/)
    expect(coreHotkeyRefusal(before, { ...before, crosshair: { ...before.crosshair, hotkey: 'Escape' } }, others, en)).toMatch(/quick panel/)
    expect(coreHotkeyRefusal(before, { ...before, crosshair: { ...before.crosshair, hotkey: 'Esc' } }, others, en)).toMatch(/quick panel/) // one key, as in the list
  })

  it('refuses the three against each other', () => {
    expect(coreHotkeyRefusal(before, { ...before, overlay: { ...before.overlay, hotkey: 'Ctrl+Shift+G' } }, [], en)).toBe('Ctrl + Shift + G is already used by the gamma hotkey.')
    expect(coreHotkeyRefusal(before, { ...before, crosshair: { ...before.crosshair, hotkey: 'Ctrl+Shift+O' } }, [], tr)).toBe('Ctrl + Shift + O zaten oyun içi gösterge kısayol tuşu için kullanılıyor.')
  })

  it('a free key, or a key that did not change, passes (a clash already stored does not block other settings)', () => {
    expect(coreHotkeyRefusal(before, { ...before, overlay: { ...before.overlay, hotkey: 'Ctrl+Alt+F11' } }, others, en)).toBeNull()
    const stored = core('Ctrl+Alt+B', 'CommandOrControl+Shift+G', 'CommandOrControl+Shift+X')
    expect(coreHotkeyRefusal(stored, stored, others, en)).toBeNull()
    expect(coreHotkeyRefusal(stored, core('ctrl+alt+b', 'CommandOrControl+Shift+G', 'CommandOrControl+Shift+X'), others, en)).toBeNull()
  })
})

const sbo = (hotkey: string | null, pads: number, enabled = true): SboSnapshot => ({ file: { enabled, hotkey }, hotkeyProblem: null, pads: Array.from({ length: pads }, () => ({})) }) as unknown as SboSnapshot
const r = (over: Partial<HotkeyReport> & { id: string; accelerator: string }): HotkeyReport => ({ feature: 'screen', label: 'x', scope: 'global', enabled: true, problem: null, settingId: null, ...over })

describe('previewKey: the soundboard overlay hold key', () => {
  it('is the row sboReports makes', () => {
    expect(sboReports(sbo('Ctrl+Shift+S', 2))[0]?.id).toBe(SBO_HOLD_ID)
  })

  it('works out the number keys again from the new hold key, as many as there are pads', () => {
    const rows = buildOverview([...sboReports(sbo('CommandOrControl+Shift+S', 3)), r({ id: 'screen.filter', accelerator: 'Ctrl+Alt+2' }), r({ id: 'other', accelerator: 'Ctrl+Shift+2' })], [], false).rows
    // The new hold key's digits (Ctrl+Alt+1..3) hit the screen filter's key before saving.
    expect(previewKey(rows, SBO_HOLD_ID, 'Ctrl+Alt+Q').clashes).toEqual(['screen.filter'])
    // The old digits (Ctrl+Shift+1..3) are gone with the old hold key.
    expect(previewKey(rows, SBO_HOLD_ID, 'Ctrl+Alt+Q').clashes).not.toContain('other')
    // Only as many digits as pads: Ctrl+Alt+4 is not taken by three pads.
    const four = buildOverview([...sboReports(sbo('Ctrl+Shift+S', 3)), r({ id: 'x', accelerator: 'Ctrl+Alt+4' })], [], false).rows
    expect(previewKey(four, SBO_HOLD_ID, 'Ctrl+Alt+Q').clashes).toEqual([])
  })

  it('agrees with the list after saving', () => {
    const reports = (hold: string): HotkeyReport[] => [...sboReports(sbo(hold, 3)), r({ id: 'screen.filter', accelerator: 'Ctrl+Alt+2' })]
    const preview = previewKey(buildOverview(reports('Ctrl+Shift+S'), [], false).rows, SBO_HOLD_ID, 'Ctrl+Alt+Q')
    const saved = buildOverview(reports('Ctrl+Alt+Q'), [], false).rows.find((x) => x.id === SBO_HOLD_ID)
    expect(saved?.conflicts).toEqual([{ kind: 'duplicate', with: preview.clashes }])
  })
})

describe('"All keyboard shortcuts" on a core key: clear the other key first, then save', () => {
  it('the save is refused while the other key holds it, and goes through once it is cleared', async () => {
    let settings = before
    let sboKey: string | null = 'Ctrl+Alt+S'
    // The soundboard overlay's own names, as its service gives them (ownHotkeysNamed, digitKeysNamed).
    const othersNow = (): AppHotkey[] =>
      sboKey === null ? [] : [{ name: 'the soundboard overlay hold key', accelerator: sboKey }, ...['1', '2'].map((d) => ({ name: 'pad keys', accelerator: `Ctrl+Alt+${d}` }))]
    // settings:update in app.ts, the core part.
    const settingsUpdate = (patch: Partial<Core>): void => {
      const next = { ...settings, ...patch }
      const refusal = coreHotkeyRefusal(settings, next, othersNow(), en)
      if (refusal) throw new Error(refusal)
      settings = next
    }
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    reg.report('core', () =>
      coreReports(settings as Settings, { overlay: null, gamma: null, crosshair: null }, (feature, hotkey) => settingsUpdate({ [feature]: { ...settings[feature], hotkey } }))
    )
    reg.report('sboverlay', () =>
      sboReports(sbo(sboKey, 2), (a) => {
        sboKey = a
      })
    )
    const p = previewKey(reg.overview().rows, 'overlay.toggle', 'Ctrl+Alt+2')
    expect(p.clashes).toEqual([SBO_HOLD_ID])
    await expect(reg.set('overlay.toggle', 'Ctrl+Alt+2')).rejects.toThrow('Ctrl + Alt + 2 is already used by pad keys.')
    for (const id of p.clashes) await reg.set(id, null)
    const after = await reg.set('overlay.toggle', 'Ctrl+Alt+2')
    expect(after.rows.find((x) => x.id === 'overlay.toggle')?.accelerator).toBe('Ctrl+Alt+2')
    expect(settings.overlay.hotkey).toBe('Ctrl+Alt+2')
  })

  it('another core key cannot be cleared, so the list says so and saving is refused', async () => {
    const settings = before
    const reg = new HotkeyRegistry({ records: () => [], safeMode: false })
    reg.report('core', () =>
      coreReports(settings as Settings, { overlay: null, gamma: null, crosshair: null }, (feature, hotkey) => {
        const refusal = coreHotkeyRefusal(settings, { ...settings, [feature]: { ...settings[feature], hotkey } }, [], en)
        if (refusal) throw new Error(refusal)
      })
    )
    const p = previewKey(reg.overview().rows, 'overlay.toggle', 'Ctrl+Shift+G')
    expect(p.clashes).toEqual(['gamma.toggle'])
    expect(reg.overview().rows.find((x) => x.id === 'gamma.toggle')?.edit).toBe('change') // a blocker in the card's prompt
    await expect(reg.set('overlay.toggle', 'Ctrl+Shift+G')).rejects.toThrow('already used by the gamma hotkey')
  })
})
