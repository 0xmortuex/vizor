/**
 * Soundboard overlay: the pure helpers (which pads, number keys, grid size, placement, keys watched
 * for the release) and the service with fakes for the window, the key states and the shortcuts:
 * hold to show, number keys only while shown, release hides, focus diagnostics, conflict checks,
 * safe mode, the file and the IPC arguments.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createDefaultSboFile,
  digitAccelerators,
  gridSize,
  holdKeys,
  overlayPads,
  padKey,
  placeGrid,
  SBO_DEFAULT_HOTKEY,
  SBO_FILE,
  SBO_POLL_MS,
  SBO_PREVIEW_MS,
  sboFileSchema,
  vkOfKey,
  type Rect,
  type SboView
} from '../src/shared/sboverlay'
import { SbOverlayService, type SboDeps, type SboTimers } from '../src/main/sboverlay/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'
import type { AppHotkey } from '../src/shared/sound-hotkeys'
import type { SoundColor } from '../src/shared/sounds'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-sbo-'))
  dirs.push(d)
  return d
}

const snd = (id: string, favourite = false, color: SoundColor = 'violet') => ({ id, name: `Sound ${id}`, color, favourite })

describe('pads', () => {
  it('number keys run 1..9 then 0, and nothing past ten', () => {
    expect([0, 1, 8, 9].map(padKey)).toEqual(['1', '2', '9', '0'])
    expect(() => padKey(10)).toThrow()
  })

  it('"favourites first" puts favourites ahead of the board order and stops at ten', () => {
    const sounds = Array.from({ length: 14 }, (_, i) => snd(`s${i}`, i === 5 || i === 12))
    const pads = overlayPads(sounds, ['s12'], { padMode: 'first', chosen: [] })
    expect(pads).toHaveLength(10)
    expect(pads.slice(0, 3).map((p) => p.soundId)).toEqual(['s5', 's12', 's0'])
    expect(pads[1]).toMatchObject({ key: '2', missing: true })
    expect(pads[9]?.key).toBe('0')
  })

  it('"only favourites" and "chosen" (in the chosen order, deleted sounds skipped)', () => {
    const sounds = [snd('a'), snd('b', true), snd('c')]
    expect(overlayPads(sounds, [], { padMode: 'favourites', chosen: [] }).map((p) => p.soundId)).toEqual(['b'])
    expect(overlayPads(sounds, [], { padMode: 'chosen', chosen: ['c', 'gone', 'a'] }).map((p) => [p.soundId, p.key])).toEqual([
      ['c', '1'],
      ['a', '2']
    ])
  })

  it('number keys while held use the hotkey modifiers', () => {
    expect(digitAccelerators('CommandOrControl+Shift+S', 3)).toEqual([
      { key: '1', accelerator: 'Ctrl+Shift+1' },
      { key: '2', accelerator: 'Ctrl+Shift+2' },
      { key: '3', accelerator: 'Ctrl+Shift+3' }
    ])
    expect(digitAccelerators('Alt+F7', 12).map((d) => d.accelerator).at(-1)).toBe('Alt+0')
  })
})

describe('window size and place', () => {
  it('five columns at most; the size scales the cells', () => {
    expect(gridSize(3, 'medium')).toMatchObject({ columns: 3, rows: 1 })
    expect(gridSize(10, 'medium')).toMatchObject({ columns: 5, rows: 2 })
    expect(gridSize(10, 'large').width).toBeGreaterThan(gridSize(10, 'small').width)
    // empty: room for the sentence
    expect(gridSize(0, 'small')).toMatchObject({ rows: 1 })
    expect(gridSize(0, 'small').width).toBeGreaterThan(gridSize(1, 'small').width)
  })

  it('placed inside the display, centred or in a corner', () => {
    const area: Rect = { x: 1920, y: 0, width: 2560, height: 1440 }
    const c = placeGrid('center', area, 400, 200)
    expect(c).toEqual({ x: 1920 + 1080, y: 620, width: 400, height: 200 })
    const br = placeGrid('bottom-right', area, 400, 200)
    expect(br.x + br.width).toBeLessThan(area.x + area.width)
    expect(br.y + br.height).toBeLessThan(area.height)
    const tl = placeGrid('top-left', area, 400, 200)
    expect(tl.x).toBeGreaterThan(area.x)
  })
})

describe('keys watched for the release', () => {
  it('maps letters, digits and F keys; every part of the hotkey is watched', () => {
    expect(vkOfKey('S')).toBe(0x53)
    expect(vkOfKey('7')).toBe(0x37)
    expect(vkOfKey('F1')).toBe(0x70)
    expect(vkOfKey('F12')).toBe(0x7b)
    expect(vkOfKey('Space')).toBeNull()
    expect(holdKeys('CommandOrControl+Shift+S')).toEqual([0x11, 0x10, 0x53])
    expect(holdKeys('Alt+F8')).toEqual([0x12, 0x77])
    expect(() => holdKeys('Ctrl+Space')).toThrow(/cannot be watched/)
  })
})

describe('file', () => {
  it('defaults: off, Ctrl+Shift+S, centred, favourites first', () => {
    const f = createDefaultSboFile()
    expect(f).toMatchObject({ enabled: false, hotkey: SBO_DEFAULT_HOTKEY, position: 'center', padMode: 'first', chosen: [] })
    expect(sboFileSchema.parse(f)).toEqual(f)
  })

  it('refuses a sound chosen twice, more than ten, and a bad opacity', () => {
    const f = createDefaultSboFile()
    expect(sboFileSchema.safeParse({ ...f, chosen: ['a', 'a'] }).success).toBe(false)
    expect(sboFileSchema.safeParse({ ...f, chosen: Array.from({ length: 11 }, (_, i) => `s${i}`) }).success).toBe(false)
    expect(sboFileSchema.safeParse({ ...f, opacity: 0.1 }).success).toBe(false)
  })

  it('is one of the data files the Doctor and the backup know', () => {
    const spec = dataFileSpec(SBO_FILE)
    if (!spec) throw new Error('sboverlay.json is not listed')
    const r = inspectDataFile(spec, JSON.stringify({ ...createDefaultSboFile(), enabled: true, chosen: ['a', 'b'] }))
    expect(r).toMatchObject({ state: 'ok', summary: ['Switched on', 'Chosen pads: 2'] })
    expect(inspectDataFile(spec, JSON.stringify({ ...createDefaultSboFile(), size: 'huge' })).state).toBe('invalid')
  })

  it('IPC arguments are validated', () => {
    expect(() => validateIpcArgs('sboverlay:set', [{ opacity: 2 }])).toThrow()
    expect(() => validateIpcArgs('sboverlay:set', [{ unknown: true }])).toThrow()
    expect(validateIpcArgs('sboverlay:set', [{ size: 'large', padMode: 'chosen', chosen: ['a'] }])).toEqual([{ size: 'large', padMode: 'chosen', chosen: ['a'] }])
    expect(() => validateIpcArgs('sboverlay:setHotkey', ['Shift'])).toThrow()
    expect(validateIpcArgs('sboverlay:setHotkey', [null])).toEqual([null])
    expect(validateIpcArgs('sboverlay:preview', [])).toEqual([])
  })
})

// ---- the service ------------------------------------------------------------------------------

class FakeTimers implements SboTimers {
  intervals = new Map<number, () => void>()
  timeouts = new Map<number, () => void>()
  private n = 0
  setInterval(fn: () => void): unknown {
    this.intervals.set(++this.n, fn)
    return this.n
  }
  clearInterval(h: unknown): void {
    this.intervals.delete(h as number)
  }
  setTimeout(fn: () => void): unknown {
    this.timeouts.set(++this.n, fn)
    return this.n
  }
  clearTimeout(h: unknown): void {
    this.timeouts.delete(h as number)
  }
  tick(): void {
    for (const fn of [...this.intervals.values()]) fn()
  }
  fireTimeouts(): void {
    for (const [k, fn] of [...this.timeouts]) {
      this.timeouts.delete(k)
      fn()
    }
  }
}

function setup(over: Partial<SboDeps> = {}, file?: object) {
  const dir = tmp()
  const filePath = path.join(dir, SBO_FILE)
  if (file) fs.writeFileSync(filePath, JSON.stringify({ ...createDefaultSboFile(), ...file }))
  const registered = new Map<string, () => void>()
  const refused = new Set<string>()
  const down = new Set<number>()
  const timers = new FakeTimers()
  const win = { shows: [] as { bounds: Rect; opacity: number; view: SboView }[], updates: [] as SboView[], hides: 0, warmed: 0 }
  const played: string[] = []
  const errors: string[] = []
  let front: number | null = 4242
  const others: AppHotkey[] = [{ name: 'the overlay hotkey', accelerator: 'CommandOrControl+Shift+O' }]
  let now = Date.parse('2026-12-06T10:00:00Z')
  const deps: SboDeps = {
    filePath,
    safeMode: false,
    hotkeysOff: null,
    registrar: {
      register: (a, cb) => {
        if (refused.has(a) || registered.has(a)) return false
        registered.set(a, cb)
        return true
      },
      unregister: (a) => {
        registered.delete(a)
      }
    },
    others: () => others,
    sounds: () => ({ sounds: [snd('a', true), snd('b'), snd('c')], missing: [], playing: [] }),
    play: async (id) => {
      if (id === 'c') throw new Error('the cable is off')
      played.push(id)
      return { warnings: [] }
    },
    window: {
      show: (bounds, opacity, view) => win.shows.push({ bounds, opacity, view }),
      update: (view) => win.updates.push(view),
      hide: () => win.hides++,
      warm: () => win.warmed++
    },
    displayArea: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
    keyDown: (vk) => down.has(vk),
    foreground: () => front,
    push: () => undefined,
    reportError: (m) => errors.push(m),
    timers,
    now: () => new Date(now),
    ...over
  }
  const s = new SbOverlayService(deps)
  return {
    s,
    registered,
    refused,
    down,
    timers,
    win,
    played,
    errors,
    others,
    setFront: (pid: number | null) => (front = pid),
    advance: (ms: number) => (now += ms),
    holdCtrlShiftS: () => [0x11, 0x10, 0x53].forEach((k) => down.add(k))
  }
}

describe('service', () => {
  it('off by default: nothing registered, and it does not claim its key for the others', () => {
    const h = setup()
    h.s.applyHotkey()
    expect(h.registered.size).toBe(0)
    expect(h.s.ownHotkeysNamed()).toEqual([])
    expect(h.s.snapshot().hotkeyActive).toBe(false)
  })

  it('switched on: the key is registered, warmed, and named for the other features', () => {
    const h = setup()
    h.s.set({ enabled: true })
    expect([...h.registered.keys()]).toEqual([SBO_DEFAULT_HOTKEY])
    expect(h.win.warmed).toBe(1)
    expect(h.s.ownHotkeysNamed()).toEqual([{ name: expect.any(String), accelerator: SBO_DEFAULT_HOTKEY }])
    expect(h.s.snapshot().hotkeyActive).toBe(true)
  })

  it("corekeys: names the pads' number keys for the core hotkeys' check, only while it is on", () => {
    const h = setup()
    expect(h.s.digitKeysNamed()).toEqual([])
    h.s.set({ enabled: true })
    // Three sounds, so three pads: the hold key's modifiers with 1, 2 and 3.
    expect(h.s.digitKeysNamed()).toEqual(['Ctrl+Shift+1', 'Ctrl+Shift+2', 'Ctrl+Shift+3'].map((accelerator) => ({ name: "the soundboard overlay's pad keys (while its hold key is held)", accelerator })))
  })

  it('safe mode: the key is not registered and the reason is shown; the preview still works', () => {
    const h = setup({ safeMode: true, hotkeysOff: 'Hotkeys are off in safe mode.' }, { enabled: true })
    h.s.applyHotkey()
    expect(h.registered.size).toBe(0)
    expect(h.s.snapshot().hotkeyProblem).toBe('Hotkeys are off in safe mode.')
    h.s.preview()
    expect(h.win.shows).toHaveLength(1)
    expect(h.win.shows[0]?.view.preview).toBe(true)
    expect(h.registered.size).toBe(0) // no number keys in a preview
    h.timers.fireTimeouts()
    expect(h.win.hides).toBe(1)
    expect(h.s.snapshot().diag.lastHideReason).toBe('preview-ended')
  })

  it('hold: shown, number keys registered, a repeat changes nothing, release hides and gives the keys back', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    expect(h.win.shows).toHaveLength(1)
    const shown = h.win.shows[0]
    expect(shown?.opacity).toBe(0.95)
    expect(shown?.view.pads.map((p) => p.key)).toEqual(['1', '2', '3'])
    expect([...h.registered.keys()].sort()).toEqual(['Ctrl+Shift+1', 'Ctrl+Shift+2', 'Ctrl+Shift+3', SBO_DEFAULT_HOTKEY].sort())
    // Windows repeats the hotkey while it is held
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    expect(h.win.shows).toHaveLength(1)
    expect(h.s.snapshot().diag.presses).toBe(1)
    // still held: stays
    h.timers.tick()
    expect(h.win.hides).toBe(0)
    expect(h.s.snapshot().visible).toBe(true)
    // let go of S
    h.advance(800)
    h.down.delete(0x53)
    h.timers.tick()
    expect(h.win.hides).toBe(1)
    expect([...h.registered.keys()]).toEqual([SBO_DEFAULT_HOTKEY])
    const d = h.s.snapshot().diag
    expect(d).toMatchObject({ lastHideReason: 'released', shownMs: 800, focusKept: true, foregroundBefore: 4242, foregroundWhileShown: 4242, focusable: false, digitsRegistered: ['1', '2', '3'] })
    expect(h.timers.intervals.size).toBe(0)
  })

  it('letting go of a modifier hides it too', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    h.down.delete(0x10)
    h.timers.tick()
    expect(h.s.snapshot().visible).toBe(false)
  })

  it('records when the front window changed while shown', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    h.setFront(1)
    h.timers.tick()
    expect(h.s.snapshot().diag).toMatchObject({ foregroundBefore: 4242, foregroundWhileShown: 1, focusKept: false })
  })

  it('a number key plays its pad; a failed pad is reported and shown in the overlay', async () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    h.registered.get('Ctrl+Shift+2')?.()
    await new Promise((r) => setTimeout(r, 0))
    expect(h.played).toEqual(['b'])
    expect(h.s.snapshot().diag.lastPick).toMatchObject({ soundId: 'b', via: 'key', error: null })
    await h.s.pick('c', 'mouse')
    expect(h.errors).toHaveLength(1)
    expect(h.errors[0]).toMatch(/the cable is off/)
    expect(h.win.updates.at(-1)?.picked).toEqual({ soundId: 'c', error: 'the cable is off' })
    expect(h.s.snapshot().diag.lastPick).toMatchObject({ soundId: 'c', via: 'mouse', error: 'the cable is off' })
  })

  it('a pick is refused when the overlay is hidden or the sound is not on it', async () => {
    const h = setup({}, { enabled: true })
    await expect(h.s.pick('a', 'mouse')).rejects.toThrow()
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    await expect(h.s.pick('zzz', 'mouse')).rejects.toThrow()
    expect(h.played).toEqual([])
  })

  it('number keys another feature holds are skipped with a reason; one taken by another app too', () => {
    const h = setup({}, { enabled: true })
    h.others.push({ name: 'sound "Airhorn"', accelerator: 'CommandOrControl+Shift+1' })
    h.refused.add('Ctrl+Shift+3')
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    const d = h.s.snapshot().diag
    expect(d.digitsRegistered).toEqual(['2'])
    expect(d.digitProblems.map((p) => p.key)).toEqual(['1', '3'])
    expect(d.digitProblems[0]?.reason).toMatch(/Airhorn/)
    expect(h.registered.has('CommandOrControl+Shift+1')).toBe(false)
  })

  it('a key-state read that fails hides the overlay and is reported', () => {
    const h = setup(
      {
        keyDown: () => {
          throw new Error('access denied')
        }
      },
      { enabled: true }
    )
    h.s.applyHotkey()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    h.timers.tick()
    expect(h.s.snapshot().visible).toBe(false)
    expect(h.errors[0]).toMatch(/access denied/)
    expect(h.s.snapshot().diag.lastError).toMatch(/access denied/)
  })

  it('hotkey checks: reserved, a number key, used by another feature, taken by another app', () => {
    const h = setup()
    expect(() => h.s.setHotkey('CommandOrControl+C')).toThrow()
    expect(() => h.s.setHotkey('CommandOrControl+Shift+5')).toThrow(/number key/)
    expect(() => h.s.setHotkey('Control+Shift+O')).toThrow(/the overlay hotkey/)
    h.s.setHotkey('Alt+F8')
    expect(h.s.snapshot().file.hotkey).toBe('Alt+F8')
    // switched on while another app holds the key
    h.refused.add('Alt+F8')
    h.s.set({ enabled: true })
    expect(h.s.snapshot().hotkeyProblem).toMatch(/another app/)
    expect(h.s.snapshot().hotkeyActive).toBe(false)
  })

  it('a stored key that clashes with a feature saved later is not registered', () => {
    const h = setup({}, { enabled: true })
    h.others.push({ name: 'the voice changer start/stop key', accelerator: 'Control+Shift+S' })
    h.s.applyHotkey()
    expect(h.registered.size).toBe(0)
    expect(h.s.snapshot().hotkeyProblem).toMatch(/voice changer/)
  })

  it('re-registering every shortcut (the app does it after a Settings change) hides a shown overlay first', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    h.s.applyHotkey()
    expect(h.s.snapshot().visible).toBe(false)
    expect(h.s.snapshot().diag.lastHideReason).toBe('hotkey-changed')
    expect([...h.registered.keys()]).toEqual([SBO_DEFAULT_HOTKEY])
  })

  it('switching off while shown hides it and frees the key; shutdown gives everything back', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    h.holdCtrlShiftS()
    h.registered.get(SBO_DEFAULT_HOTKEY)?.()
    h.s.set({ enabled: false })
    expect(h.s.snapshot().visible).toBe(false)
    expect(h.registered.size).toBe(0)
    h.s.set({ enabled: true })
    h.s.shutdown()
    expect(h.registered.size).toBe(0)
  })

  it('size and position place the window on the game display', () => {
    const h = setup({ displayArea: () => ({ x: -1920, y: 0, width: 1920, height: 1080 }) }, { enabled: true, size: 'large', position: 'top-left' })
    h.s.preview()
    const b = h.win.shows[0]?.bounds
    expect(b?.x).toBe(-1920 + 24)
    expect(b?.y).toBe(24)
    expect(b?.width).toBe(gridSize(3, 'large').width)
  })

  it('constants the overlay relies on', () => {
    expect(SBO_POLL_MS).toBeLessThanOrEqual(50)
    expect(SBO_PREVIEW_MS).toBe(4000)
  })
})

describe('overlay window preload', () => {
  it('imports only electron, type-only modules and the zod-free channel names (a sandboxed preload may only require electron)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload', 'sboverlay.ts'), 'utf8')
    const runtime = [...src.matchAll(/^import (?!type )[^\n]*from '([^']+)'/gm)].map((m) => m[1])
    expect(runtime.sort()).toEqual(['../shared/sboverlay-channels', 'electron'])
    const channels = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'sboverlay-channels.ts'), 'utf8')
    expect(channels).not.toMatch(/^import /m)
  })
})
