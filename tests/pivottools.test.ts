/**
 * pivottools: resolution keep-or-revert, stretched presets, the eye protection key, the VALORANT hotkey pause and
 * This PC. Everything runs against in-memory fakes: no test changes a real display, key or setting.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createDefaultPivotFile,
  featureSupport,
  pivotFileSchema,
  stretchPresets,
  valorantRunning,
  type HardwareFacts,
  type PivotState
} from '../src/shared/pivottools'
import { PivotToolsService, RES_TARGET } from '../src/main/pivottools/service'
import { FAKE_HARDWARE, HardwareService } from '../src/main/pivottools/hardware'
import { createPivotToolsHandlers, pivotToolsIpcArgSchemas } from '../src/main/pivottools/handlers'
import { MemoryResolutionBackend, ResolutionService } from '../src/main/screen/resolution'
import { createScreenHandlers } from '../src/main/screen/handlers'
import type { ScreenColorService } from '../src/main/screen/color'
import { RecordingShortcuts, type ShortcutBackend } from '../src/main/hotkey-registry'
import type { ChangeInput, ChangeRecorder } from '../src/main/restore/types'

class Journal implements ChangeRecorder {
  lines: { id: string; c: ChangeInput; status: string; note?: string; after?: string }[] = []
  begin(c: ChangeInput): string {
    const id = `j${this.lines.length + 1}`
    this.lines.push({ id, c, status: 'pending' })
    return id
  }
  applied(id: string): void {
    const l = this.lines.find((x) => x.id === id)
    if (l) l.status = 'applied'
  }
  failed(id: string, error: string): void {
    const l = this.lines.find((x) => x.id === id)
    if (l) Object.assign(l, { status: 'failed', note: error })
  }
  discard(id: string): void {
    this.lines = this.lines.filter((x) => x.id !== id)
  }
  reverted(_s: string, target: string, o: { ok: boolean; note?: string; error?: string }): void {
    const l = [...this.lines].reverse().find((x) => x.c.target === target && (x.status === 'applied' || x.status === 'pending'))
    if (l) Object.assign(l, { status: o.ok ? 'restored' : 'restore-failed', note: o.ok ? o.note : o.error })
  }
  amended(_s: string, target: string, p: { what: string; after: string }): void {
    const l = [...this.lines].reverse().find((x) => x.c.target === target && x.status === 'applied')
    if (l) l.after = p.after
  }
}

/** Fake Windows shortcuts: what is registered now. */
class FakeKeys implements ShortcutBackend {
  live = new Map<string, () => void>()
  refuse = new Set<string>()
  register(a: string, cb: () => void): boolean {
    if (this.refuse.has(a) || this.live.has(a)) return false
    this.live.set(a, cb)
    return true
  }
  unregister(a: string): void {
    this.live.delete(a)
  }
  unregisterAll(): void {
    this.live.clear()
  }
}

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pivottools-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

function harness(over: { safeMode?: boolean; others?: { name: string; accelerator: string }[] } = {}) {
  const backend = new MemoryResolutionBackend()
  const resolution = new ResolutionService({ filePath: path.join(dir, 'screen.json'), safeMode: true, backend, log: () => undefined })
  const journal = new Journal()
  const keys = new FakeKeys()
  const shortcuts = new RecordingShortcuts(() => keys, () => 1)
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = []
  const notices: string[] = []
  const reports: string[] = []
  const states: PivotState[] = []
  let eyeOn = false
  let clock = 1_000_000
  const svc = new PivotToolsService({
    filePath: path.join(dir, 'pivottools.json'),
    safeMode: over.safeMode ?? false,
    resolution,
    recorder: journal,
    registrar: shortcuts,
    shortcuts,
    hotkeysOff: over.safeMode ? 'Safe mode registers no hotkeys.' : null,
    otherKeys: () => over.others ?? [],
    toggleEye: async () => {
      eyeOn = !eyeOn
    },
    notify: (title) => notices.push(title),
    changed: (s) => states.push(s),
    report: (m) => reports.push(m),
    log: () => undefined,
    now: () => new Date(clock),
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false }
      timers.push(t)
      return t
    },
    clearTimer: (h) => {
      ;(h as { cleared: boolean }).cleared = true
    }
  })
  const screen = createScreenHandlers({ resolution, color: {} as ScreenColorService, guard: svc })
  const fire = (): void => {
    const live = timers.filter((t) => !t.cleared)
    const last = live[live.length - 1]
    if (!last) throw new Error('no timer running')
    last.cleared = true
    last.fn()
  }
  return { svc, backend, resolution, journal, keys, shortcuts, timers, notices, reports, states, screen, fire, eyeOn: () => eyeOn, tick: (ms: number) => (clock += ms) }
}

// ---- pure logic -----------------------------------------------------------------------------------------------

describe('pure logic', () => {
  it('VALORANT counts only when the game itself runs, not Vanguard alone', () => {
    expect(valorantRunning(['explorer.exe', 'vgc.exe'])).toBe(false)
    expect(valorantRunning(['VALORANT-Win64-Shipping.exe'])).toBe(true)
    expect(valorantRunning(['valorant.exe'])).toBe(true)
  })

  it('stretched presets fit the display and are narrower than it', () => {
    const p = stretchPresets({ width: 1920, height: 1080 })
    expect(p.map((x) => `${x.width}x${x.height} ${x.aspect}`)).toEqual(['1440x1080 4:3', '1280x960 4:3', '1024x768 4:3', '1280x1024 5:4', '1680x1050 16:10', '1440x900 16:10'])
    expect(stretchPresets({ width: 2560, height: 1440 }).some((x) => x.width === 1920 && x.height === 1440)).toBe(true)
    expect(stretchPresets({ width: 1366, height: 768 }).map((x) => `${x.width}x${x.height}`)).toEqual(['1024x768'])
    expect(stretchPresets(null)).toEqual([])
  })

  it('the default file passes its schema', () => {
    expect(pivotFileSchema.parse(createDefaultPivotFile())).toEqual({ version: 1, eyeHotkey: null, valorantPause: true, pendingRes: null })
  })

  const facts = (over: Partial<HardwareFacts> = {}): HardwareFacts => ({
    gpus: { ok: true, value: [{ name: 'NVIDIA GeForce RTX 4070', vendor: 'nvidia' }] },
    displays: { ok: true, value: [{ device: 'D1', primary: true, width: 1920, height: 1080, hz: 144, maxHz: 165 }] },
    mics: { ok: true, value: ['Microphone (USB)', 'CABLE Output (VB-Audio Virtual Cable)'] },
    ...over
  })
  const verdict = (f: HardwareFacts, id: string): string | undefined => featureSupport(f).find((x) => x.id === id)?.verdict

  it('NVIDIA-only features follow the graphics card', () => {
    expect(verdict(facts(), 'customRes')).toBe('yes')
    const amd = facts({ gpus: { ok: true, value: [{ name: 'AMD Radeon RX 7800 XT', vendor: 'amd' }] } })
    expect(verdict(amd, 'customRes')).toBe('no')
    expect(featureSupport(amd).find((x) => x.id === 'nvprofile')?.why).toBe('nvidiaOnly')
    expect(verdict(amd, 'eye')).toBe('yes')
    expect(verdict(amd, 'filter')).toBe('yes')
  })

  it('a failed read is unknown, never a guess', () => {
    const f = facts({ gpus: { ok: false, error: 'WMI timed out' } })
    expect(verdict(f, 'customRes')).toBe('unknown')
    expect(featureSupport(f).find((x) => x.id === 'customRes')?.why).toBe('readFailed')
  })

  it('the voice changer needs a real microphone and VB-Cable', () => {
    expect(verdict(facts(), 'voicefx')).toBe('yes')
    expect(featureSupport(facts({ mics: { ok: true, value: ['Microphone (USB)'] } })).find((x) => x.id === 'voicefx')?.why).toBe('noCable')
    const none = facts({ mics: { ok: true, value: ['CABLE Output (VB-Audio Virtual Cable)'] } })
    expect(verdict(none, 'mic')).toBe('no')
    expect(verdict(none, 'voicefx')).toBe('no')
  })

  it('a 60 Hz-only setup cannot raise the refresh rate', () => {
    expect(verdict(facts({ displays: { ok: true, value: [{ device: 'D1', primary: true, width: 1920, height: 1080, hz: 60, maxHz: 60 }] } }), 'refresh')).toBe('no')
    expect(verdict(facts(), 'refresh')).toBe('yes')
  })
})

// ---- resolution keep-or-revert --------------------------------------------------------------------------------

describe('resolution keep-or-revert', () => {
  it('a change starts the 15 s countdown and the journal records it before the change', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    expect(h.backend.mode).toMatchObject({ width: 1440, height: 1080 })
    const st = h.svc.state()
    expect(st.pending?.before).toMatchObject({ width: 1920, height: 1080, refreshHz: 144, stretch: false })
    expect(st.pending?.after).toMatchObject({ width: 1440, height: 1080, stretch: true })
    expect(h.timers[0]?.ms).toBe(15_000)
    expect(h.journal.lines).toHaveLength(1)
    expect(h.journal.lines[0]).toMatchObject({ status: 'applied', c: { source: 'resolution', target: RES_TARGET, before: '1920 x 1080 @ 144 Hz' } })
  })

  it('nothing pressed: the exact mode before comes back and a notice says why', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    h.fire()
    expect(h.backend.mode).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
    expect(h.backend.stretch).toBe(false)
    expect(h.svc.state().pending).toBeNull()
    expect(h.journal.lines[0]?.status).toBe('restored')
    expect(h.notices).toContain('Resolution put back')
  })

  it('Keep stops the countdown; the change stays and History can still undo it', async () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    h.svc.keep()
    expect(h.timers.every((t) => t.cleared)).toBe(true)
    expect(h.backend.mode).toMatchObject({ width: 1440, height: 1080 })
    expect(h.journal.lines[0]?.status).toBe('applied')
    const owner = h.svc.owner()
    expect(await owner.current({} as never)).toBe('1440 x 1080 @ 144 Hz (stretched)')
    await owner.undo({ ref: { before: { width: 1920, height: 1080, refreshHz: 144, stretch: false } } } as never)
    expect(h.backend.mode).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
    expect(h.journal.lines[0]?.status).toBe('restored')
  })

  it('Go back now puts it back at once', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1280, height: 720 })
    h.svc.revert('button')
    expect(h.backend.mode).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
    expect(h.notices).toEqual([]) // the person asked for it: no notice
  })

  it('a crash during the countdown is put back at the next start', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    // A new run reads the same pivottools.json; its display is still at the changed mode.
    const backend = h.backend
    const resolution = new ResolutionService({ filePath: path.join(dir, 'screen.json'), safeMode: true, backend, log: () => undefined })
    const journal = new Journal()
    const keys = new RecordingShortcuts(() => new FakeKeys())
    const next = new PivotToolsService({
      filePath: path.join(dir, 'pivottools.json'),
      safeMode: false,
      resolution,
      recorder: journal,
      registrar: keys,
      shortcuts: keys,
      hotkeysOff: null,
      otherKeys: () => [],
      toggleEye: async () => undefined,
      notify: () => undefined,
      changed: () => undefined,
      report: () => undefined,
      log: () => undefined,
      now: () => new Date(),
      setTimer: () => null,
      clearTimer: () => undefined
    })
    next.recoverOnStartup()
    expect(backend.mode).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
    expect(next.state().pending).toBeNull()
  })

  it('closing Vizor during the countdown puts the mode back', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    h.svc.onQuit()
    expect(h.backend.mode).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
  })

  it('a second change during the countdown keeps the first "before" and restarts the timer', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    h.screen['screen:resApply']({ width: 1280, height: 720 })
    expect(h.svc.state().pending?.before).toMatchObject({ width: 1920, height: 1080 })
    expect(h.timers.filter((t) => !t.cleared)).toHaveLength(1)
    expect(h.journal.lines).toHaveLength(1)
    h.fire()
    expect(h.backend.mode).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
  })

  it('no change (the size in use) starts no countdown and leaves no journal line', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1920, height: 1080 })
    expect(h.svc.state().pending).toBeNull()
    expect(h.timers).toHaveLength(0)
    expect(h.journal.lines).toHaveLength(0)
  })

  it('a failed change is journaled as failed and leaves nothing pending', () => {
    const h = harness()
    h.backend.failSet = new Error('Windows refused the mode')
    expect(() => h.screen['screen:resApply']({ width: 1440, height: 1080 })).toThrow('Windows refused the mode')
    expect(h.svc.state().pending).toBeNull()
    expect(h.journal.lines[0]).toMatchObject({ status: 'failed', note: 'Windows refused the mode' })
  })

  it('a failed put-back is reported, journaled and not retried', () => {
    const h = harness()
    h.screen['screen:resApply']({ width: 1440, height: 1080 })
    h.backend.failSet = new Error('the display went away')
    h.fire()
    expect(h.reports[0]).toMatch(/could not put back 1920 x 1080 @ 144 Hz: the display went away/)
    expect(h.svc.state().pending).toBeNull()
    expect(h.journal.lines[0]?.status).toBe('restore-failed')
  })

  it('Keep with nothing waiting raises a plain sentence', () => {
    const h = harness()
    expect(() => h.svc.keep()).toThrow('No resolution change is waiting to be kept.')
  })
})

// ---- eye protection key ---------------------------------------------------------------------------------------

describe('eye protection key', () => {
  it('registers, toggles eye protection and can be cleared', async () => {
    const h = harness()
    h.svc.setEyeHotkey('CommandOrControl+Shift+E')
    const cb = h.keys.live.get('CommandOrControl+Shift+E')
    expect(cb).toBeDefined()
    cb?.()
    await Promise.resolve()
    expect(h.eyeOn()).toBe(true)
    h.svc.setEyeHotkey(null)
    expect(h.keys.live.size).toBe(0)
    expect(h.svc.state().eyeHotkey).toBeNull()
  })

  it('refuses a key another Vizor action uses, and a reserved one', () => {
    const h = harness({ others: [{ name: 'Show or hide the overlay', accelerator: 'Ctrl+Shift+O' }] })
    expect(() => h.svc.setEyeHotkey('CommandOrControl+Shift+O')).toThrow(/already used by Show or hide the overlay/)
    expect(() => h.svc.setEyeHotkey('Alt+F4')).toThrow()
    expect(h.svc.state().eyeHotkey).toBeNull()
  })

  it('a key Windows refuses is saved with the reason shown', () => {
    const h = harness()
    h.keys.refuse.add('F10')
    const st = h.svc.setEyeHotkey('F10')
    expect(st.eyeHotkey).toBe('F10')
    expect(st.eyeHotkeyProblem).toMatch(/another program already uses it/)
  })

  it('safe mode registers nothing', () => {
    const h = harness({ safeMode: true })
    const st = h.svc.setEyeHotkey('F10')
    expect(h.keys.live.size).toBe(0)
    expect(st.eyeHotkeyProblem).toBe('Safe mode registers no hotkeys.')
  })
})

// ---- VALORANT pause ---------------------------------------------------------------------------------------------

describe('VALORANT pause', () => {
  it('releases every recorded key while the game runs and takes them back after', () => {
    const h = harness()
    h.shortcuts.register('F8', () => undefined) // another feature's key
    h.svc.setEyeHotkey('F10')
    expect([...h.keys.live.keys()].sort()).toEqual(['F10', 'F8'])
    h.svc.onProcesses(['explorer.exe', 'VALORANT-Win64-Shipping.exe'])
    expect(h.keys.live.size).toBe(0)
    expect(h.svc.state()).toMatchObject({ valorantRunning: true, hotkeysPaused: true })
    expect(h.notices).toContain('Hotkeys paused for VALORANT')
    h.svc.onProcesses(['explorer.exe'])
    expect([...h.keys.live.keys()].sort()).toEqual(['F10', 'F8'])
    expect(h.svc.state().hotkeysPaused).toBe(false)
    expect(h.notices).toContain('Hotkeys back on')
  })

  it('a key a feature sets while paused is registered when the pause ends', () => {
    const h = harness()
    h.svc.onProcesses(['VALORANT-Win64-Shipping.exe'])
    h.svc.setEyeHotkey('F10')
    expect(h.keys.live.size).toBe(0)
    h.svc.onProcesses([])
    expect(h.keys.live.has('F10')).toBe(true)
  })

  it('with the setting off the keys stay; turning it off while paused takes them back', () => {
    const h = harness()
    h.shortcuts.register('F8', () => undefined)
    h.svc.onProcesses(['VALORANT-Win64-Shipping.exe'])
    expect(h.keys.live.size).toBe(0)
    h.svc.setValorantPause(false)
    expect(h.keys.live.has('F8')).toBe(true)
    h.svc.setValorantPause(true)
    expect(h.keys.live.size).toBe(0)
  })

  it('Vanguard alone (vgc.exe) pauses nothing', () => {
    const h = harness()
    h.shortcuts.register('F8', () => undefined)
    h.svc.onProcesses(['vgc.exe'])
    expect(h.keys.live.has('F8')).toBe(true)
  })

  it('a key Windows refuses after the game shows as taken', () => {
    const h = harness()
    h.shortcuts.register('F8', () => undefined)
    h.svc.onProcesses(['VALORANT-Win64-Shipping.exe'])
    h.keys.refuse.add('F8')
    h.svc.onProcesses([])
    expect(h.shortcuts.list().find((r) => r.accelerator === 'F8')?.ok).toBe(false)
  })

  it('unregisterAll while paused forgets every held key', () => {
    const h = harness()
    h.shortcuts.register('F8', () => undefined)
    h.shortcuts.pause()
    h.shortcuts.unregisterAll()
    expect(h.shortcuts.resume()).toEqual([])
    expect(h.keys.live.size).toBe(0)
  })
})

// ---- This PC ----------------------------------------------------------------------------------------------------

describe('This PC', () => {
  it('reads each part on its own; a failure shows on its row only', async () => {
    const svc = new HardwareService(
      { ...FAKE_HARDWARE, gpus: () => Promise.reject(new Error('WMI timed out')) },
      () => new Date('2026-12-13T10:00:00Z'),
      () => undefined
    )
    const s = await svc.get()
    expect(s.gpus).toEqual({ ok: false, error: 'WMI timed out' })
    expect(s.displays.ok).toBe(true)
    expect(s.cable).toBe(true)
    expect(s.features.find((f) => f.id === 'customRes')?.verdict).toBe('unknown')
  })

  it('keeps the last read until asked again', async () => {
    let n = 0
    const svc = new HardwareService({ ...FAKE_HARDWARE, mics: () => Promise.resolve([`Mic ${++n}`]) }, () => new Date(), () => undefined)
    expect((await svc.get()).mics).toEqual({ ok: true, value: ['Mic 1'] })
    expect((await svc.get()).mics).toEqual({ ok: true, value: ['Mic 1'] })
    expect((await svc.refresh()).mics).toEqual({ ok: true, value: ['Mic 2'] })
  })
})

// ---- IPC --------------------------------------------------------------------------------------------------------

describe('IPC', () => {
  it('every channel has a handler and an argument schema', () => {
    const h = harness()
    const handlers = createPivotToolsHandlers(h.svc, new HardwareService(FAKE_HARDWARE, () => new Date(), () => undefined))
    expect(Object.keys(handlers).sort()).toEqual(Object.keys(pivotToolsIpcArgSchemas).sort())
    expect(pivotToolsIpcArgSchemas['pivottools:eyeHotkey'].safeParse(['F10']).success).toBe(true)
    expect(pivotToolsIpcArgSchemas['pivottools:valorantPause'].safeParse(['yes']).success).toBe(false)
  })
})
