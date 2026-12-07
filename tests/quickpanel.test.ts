/**
 * Quick panel: which existing service call each tile makes (planTile + executeQpAction), the live tile states,
 * the arrow-key moves, the window size, and the service with fakes for the window, the front window and the
 * shortcuts: the toggle hotkey, the panel keys only while open, closing on Esc / the hotkey / another window in
 * front, clash checks and the hotkey registry's rows, safe mode, the file and the IPC arguments.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createDefaultQpFile,
  moveFocus,
  moveTile,
  nextSavedCrosshair,
  panelSize,
  placePanel,
  planTile,
  planTiles,
  QP_DEFAULT_HOTKEY,
  QP_FILE,
  QP_NAV_KEYS,
  QP_TILE_IDS,
  qpFileSchema,
  type QpAction,
  type QpInput,
  type QpView
} from '../src/shared/quickpanel'
import { QuickPanelService, type QpDeps, type QpTimers } from '../src/main/quickpanel/service'
import { executeQpAction, readQpInput, type QpWireDeps } from '../src/main/quickpanel/wire'
import { quickPanelReports } from '../src/main/quickpanel/hotkeys'
import { buildOverview } from '../src/shared/hotkey-registry'
import { validateIpcArgs } from '../src/main/ipc-validation'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'
import { FILE_RULES } from '../src/main/settings-backup/plan'
import { VOICEFX_PRESETS } from '../src/shared/voicefx-effects'
import { t } from '../src/main/i18n'
import type { AppHotkey } from '../src/shared/sound-hotkeys'
import type { QuickActionView } from '../src/shared/quick-actions'
import type { Rect } from '../src/shared/sboverlay'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-qp-'))
  dirs.push(d)
  return d
}

function quickView(id: 'crosshair' | 'mic', on: boolean, available = true): QuickActionView {
  return { id, label: id, on, stateText: on ? 'Showing' : 'Hidden', verb: 'x', available, unavailableReason: available ? null : 'The microphone is starting.', hotkey: { accelerator: null, where: 'quick', problem: null } }
}

function input(over: Partial<QpInput> = {}): QpInput {
  return {
    status: {
      safeMode: true,
      boost: { active: null, last: null, pendingGameId: null },
      runningGames: [],
      crosshair: { visible: false, source: null, presetName: null, gameName: null, displayLabel: null, displayHow: null, error: null }
    },
    quick: [quickView('crosshair', false), quickView('mic', false)],
    crosshairs: [
      { id: 'c1', name: 'Dot' },
      { id: 'c2', name: 'Cross' }
    ],
    crosshairShownId: null,
    voicefx: { running: false, phase: 'idle', effects: { ...VOICEFX_PRESETS.natural }, error: null },
    color: { eyeOn: false, visionOn: false, visionPreset: 'deuteranopia', filterOn: false, matrixProblem: null },
    ...over
  }
}

const game = (id: string, name: string, weak = false) => ({ gameId: id, name, exe: `${id}.exe`, pids: [1], weak })

// ---- tile -> service call ---------------------------------------------------------------------------

describe('tile -> service call', () => {
  it('boost: applies to the one running game, restores when on, refuses with no game or several', () => {
    expect(planTile('boost', input(), t)).toMatchObject({ action: null, view: { available: false, reason: 'Start a game first.' } })
    const one = input({ status: { ...input().status, runningGames: [game('g1', 'Valorant'), game('g2', 'Launcher', true)] } })
    expect(planTile('boost', one, t).action).toEqual({ kind: 'boost-apply', gameId: 'g1', gameName: 'Valorant' })
    const two = input({ status: { ...input().status, runningGames: [game('g1', 'A'), game('g2', 'B')] } })
    expect(planTile('boost', two, t)).toMatchObject({ action: null, view: { reason: expect.stringMatching(/Several games/) } })
    const active = input({ status: { ...input().status, boost: { active: { gameId: 'g1', gameName: 'Valorant', startedAt: 'x', errors: [] }, last: null, pendingGameId: null } } })
    expect(planTile('boost', active, t)).toMatchObject({ action: { kind: 'boost-restore' }, view: { on: true, state: 'On: Valorant' } })
  })

  it('crosshair and microphone go through the quick actions (their availability included)', () => {
    expect(planTile('crosshair', input(), t).action).toEqual({ kind: 'quick', id: 'crosshair' })
    expect(planTile('mic', input(), t).action).toEqual({ kind: 'quick', id: 'mic' })
    const busy = input({ quick: [quickView('mic', false, false)] })
    expect(planTile('mic', busy, t)).toMatchObject({ action: null, view: { reason: 'The microphone is starting.' } })
    // No engine: the quick strip has no mic view.
    expect(planTile('mic', input({ quick: [] }), t)).toMatchObject({ action: null, view: { reason: 'The microphone engine was not found.' } })
  })

  it('next crosshair cycles the saved ones and wraps', () => {
    expect(planTile('crosshair-next', input(), t).action).toEqual({ kind: 'crosshair-show', id: 'c1' })
    expect(planTile('crosshair-next', input({ crosshairShownId: 'c1' }), t).action).toEqual({ kind: 'crosshair-show', id: 'c2' })
    expect(planTile('crosshair-next', input({ crosshairShownId: 'c2' }), t).action).toEqual({ kind: 'crosshair-show', id: 'c1' })
    // A stock crosshair on screen: start at the first saved one.
    expect(nextSavedCrosshair([{ id: 'c1', name: 'Dot' }], 'stock-dot')?.id).toBe('c1')
    expect(planTile('crosshair-next', input({ crosshairs: [] }), t)).toMatchObject({ action: null, view: { state: 'None saved' } })
  })

  it('voice changer: on/off, and the presets step both ways (wrapping, own settings start at the ends)', () => {
    expect(planTile('voicefx', input(), t).action).toEqual({ kind: 'voicefx', on: true })
    expect(planTile('voicefx', input({ voicefx: { ...input().voicefx, running: true, phase: 'ready' } }), t)).toMatchObject({ action: { kind: 'voicefx', on: false }, view: { on: true } })
    expect(planTile('voicefx', input({ voicefx: { ...input().voicefx, phase: 'starting' } }), t).action).toBeNull()
    expect(planTile('voicefx-next', input(), t)).toMatchObject({ action: { kind: 'voicefx-preset', id: 'robot' }, view: { state: 'Natural' } })
    expect(planTile('voicefx-prev', input(), t).action).toEqual({ kind: 'voicefx-preset', id: 'echo' })
    const custom = input({ voicefx: { ...input().voicefx, effects: { ...VOICEFX_PRESETS.natural, crackle: 3 } } })
    expect(planTile('voicefx-next', custom, t)).toMatchObject({ action: { id: 'natural' }, view: { state: 'Own settings' } })
    expect(planTile('voicefx-prev', custom, t).action).toEqual({ kind: 'voicefx-preset', id: 'echo' })
  })

  it('eye protection, colour vision and the screen filter flip their state', () => {
    expect(planTile('eye', input(), t).action).toEqual({ kind: 'eye', on: true })
    expect(planTile('vision', input(), t).action).toEqual({ kind: 'vision', on: true })
    expect(planTile('filter', input(), t).action).toEqual({ kind: 'filter', on: true })
    const on = input({ color: { eyeOn: true, visionOn: true, visionPreset: 'tritanopia', filterOn: true, matrixProblem: null } })
    expect(planTile('eye', on, t)).toMatchObject({ action: { kind: 'eye', on: false }, view: { on: true, state: 'On' } })
    expect(planTile('vision', on, t)).toMatchObject({ action: { kind: 'vision', on: false }, view: { state: 'Tritanopia' } })
    expect(planTile('filter', on, t).action).toEqual({ kind: 'filter', on: false })
  })

  it('every action goes to the existing service', async () => {
    const calls: string[] = []
    const rec =
      (name: string) =>
      async (...args: unknown[]): Promise<void> => {
        calls.push(`${name}(${args.map((a) => JSON.stringify(a)).join(',')})`)
      }
    const d: QpWireDeps = {
      status: () => {
        throw new Error('not read')
      },
      quickViews: () => [],
      quickRun: rec('quick.run'),
      savedCrosshairs: () => [],
      crosshairShownId: () => null,
      showCrosshair: (id) => void calls.push(`crosshair.showPreset("${id}")`),
      applyBoost: rec('controller.applyBoost'),
      restoreBoost: async () => {
        calls.push('controller.restoreBoostNow()')
        return { errors: [] }
      },
      voicefx: () => {
        throw new Error('not read')
      },
      voicefxStart: rec('voicefx.start'),
      voicefxStop: rec('voicefx.stop'),
      voicefxPreset: rec('voicefx.setPreset'),
      color: () => {
        throw new Error('not read')
      },
      setEye: rec('color.setEye'),
      setVision: rec('color.setVision'),
      setFilter: rec('color.setFilterOn')
    }
    const actions: QpAction[] = [
      { kind: 'boost-apply', gameId: 'g1', gameName: 'X' },
      { kind: 'boost-restore' },
      { kind: 'quick', id: 'crosshair' },
      { kind: 'quick', id: 'mic' },
      { kind: 'crosshair-show', id: 'c2' },
      { kind: 'voicefx', on: true },
      { kind: 'voicefx', on: false },
      { kind: 'voicefx-preset', id: 'radio' },
      { kind: 'eye', on: true },
      { kind: 'vision', on: false },
      { kind: 'filter', on: true }
    ]
    for (const a of actions) await executeQpAction(d, a)
    expect(calls).toEqual([
      'controller.applyBoost("g1")',
      'controller.restoreBoostNow()',
      'quick.run("crosshair")',
      'quick.run("mic")',
      'crosshair.showPreset("c2")',
      'voicefx.start()',
      'voicefx.stop()',
      'voicefx.setPreset("radio")',
      'color.setEye(true)',
      'color.setVision(false)',
      'color.setFilterOn(true)'
    ])
    // A restore with problems is raised, not swallowed.
    await expect(executeQpAction({ ...d, restoreBoost: async () => ({ errors: ['power plan'] }) }, { kind: 'boost-restore' })).rejects.toThrow(/power plan/)
  })

  it('reads the live state from the services', () => {
    const d = {
      status: () => ({ ...input().status, helper: {}, bypass: {}, gamma: {}, overlay: {}, hotkeys: {}, dnsSnapshotAt: null, lastError: null }),
      quickViews: () => [quickView('mic', true)],
      savedCrosshairs: () => [{ id: 'c1', name: 'Dot' }],
      crosshairShownId: () => 'c1',
      voicefx: () => ({ running: true, phase: 'ready', error: null, file: { ...VOICEFX_PRESETS.robot } }),
      color: () => ({ file: { eye: { on: true, level: 50 }, vision: { on: false, preset: 'enemy', hotkey: null } }, filterOn: true, matrixProblem: null })
    } as unknown as QpWireDeps
    const x = readQpInput(d)
    expect(x.voicefx).toMatchObject({ running: true, effects: VOICEFX_PRESETS.robot })
    expect(x.color).toEqual({ eyeOn: true, visionOn: false, visionPreset: 'enemy', filterOn: true, matrixProblem: null })
    expect(x.crosshairShownId).toBe('c1')
    expect(planTile('voicefx-next', x, t).view.state).toBe('Robot')
  })
})

// ---- moving, size, file ---------------------------------------------------------------------------

describe('arrow keys, size and place', () => {
  it('left/right wrap along the tiles; up/down move a row and stay at the edges', () => {
    // 10 tiles in 5 columns
    expect(moveFocus(0, 'Left', 10, 5)).toBe(9)
    expect(moveFocus(9, 'Right', 10, 5)).toBe(0)
    expect(moveFocus(2, 'Down', 10, 5)).toBe(7)
    expect(moveFocus(7, 'Down', 10, 5)).toBe(7)
    expect(moveFocus(7, 'Up', 10, 5)).toBe(2)
    expect(moveFocus(2, 'Up', 10, 5)).toBe(2)
    // 7 tiles: below the 4th there is no tile, so Down goes to the last one
    expect(moveFocus(3, 'Down', 7, 5)).toBe(6)
    expect(moveFocus(0, 'Right', 0, 5)).toBe(0)
  })

  it('panel size and its place on the game display', () => {
    expect(panelSize(10)).toMatchObject({ columns: 5 })
    expect(panelSize(3).columns).toBe(3)
    expect(panelSize(10).height).toBeGreaterThan(panelSize(5).height)
    const area: Rect = { x: 1920, y: 0, width: 2560, height: 1440 }
    const p = placePanel(area, 400, 200)
    expect(p.x).toBe(1920 + 1080)
    expect(p.y).toBeGreaterThan(0)
    expect(p.y + p.height).toBeLessThan(area.height / 2 + 200)
  })
})

describe('file', () => {
  it('defaults: off, Ctrl+Shift+Q, every tile shown in the standard order', () => {
    const f = createDefaultQpFile()
    expect(f).toMatchObject({ enabled: false, hotkey: QP_DEFAULT_HOTKEY })
    expect(f.tiles.map((x) => x.id)).toEqual([...QP_TILE_IDS])
    expect(qpFileSchema.parse(f)).toEqual(f)
  })

  it('refuses a tile listed twice or missing', () => {
    const f = createDefaultQpFile()
    const dup = [...f.tiles]
    dup[1] = { id: 'boost', show: true }
    expect(qpFileSchema.safeParse({ ...f, tiles: dup }).success).toBe(false)
    expect(qpFileSchema.safeParse({ ...f, tiles: f.tiles.slice(1) }).success).toBe(false)
  })

  it('moves tiles up and down, not past the ends', () => {
    const f = createDefaultQpFile()
    expect(moveTile(f.tiles, 'crosshair', -1).map((x) => x.id).slice(0, 2)).toEqual(['crosshair', 'boost'])
    expect(() => moveTile(f.tiles, 'boost', -1)).toThrow()
    expect(() => moveTile(f.tiles, 'filter', 1)).toThrow()
  })

  it('hidden tiles are left out of the panel, in the saved order', () => {
    const f = createDefaultQpFile()
    const tiles = moveTile(f.tiles, 'eye', -1).map((x) => (x.id === 'boost' || x.id === 'mic' ? { ...x, show: false } : x))
    expect(planTiles({ ...f, tiles }, input(), t).map((x) => x.view.id)).toEqual(['crosshair', 'crosshair-next', 'voicefx', 'voicefx-prev', 'eye', 'voicefx-next', 'vision', 'filter'])
  })

  it('is one of the data files the Doctor and the backup know', () => {
    const spec = dataFileSpec(QP_FILE)
    if (!spec) throw new Error('quickpanel.json is not listed')
    const f = createDefaultQpFile()
    const r = inspectDataFile(spec, JSON.stringify({ ...f, enabled: true, tiles: f.tiles.map((x, i) => ({ ...x, show: i < 4 })) }))
    expect(r).toMatchObject({ state: 'ok', summary: ['Switched on', 'Tiles shown: 4'] })
    expect(inspectDataFile(spec, JSON.stringify({ ...f, tiles: [] })).state).toBe('invalid')
    expect(FILE_RULES[QP_FILE]).toMatchObject({ kind: 'area', areas: ['settings'] })
  })

  it('IPC arguments are validated', () => {
    expect(() => validateIpcArgs('quickpanel:set', [{ unknown: true }])).toThrow()
    expect(() => validateIpcArgs('quickpanel:set', [{ tiles: [{ id: 'nope', show: true }] }])).toThrow()
    expect(validateIpcArgs('quickpanel:set', [{ enabled: true }])).toEqual([{ enabled: true }])
    expect(() => validateIpcArgs('quickpanel:setHotkey', ['Q'])).toThrow()
    expect(validateIpcArgs('quickpanel:setHotkey', [null])).toEqual([null])
    expect(validateIpcArgs('quickpanel:open', [true])).toEqual([true])
    expect(() => validateIpcArgs('quickpanel:open', ['yes'])).toThrow()
  })
})

// ---- the service ------------------------------------------------------------------------------

class FakeTimers implements QpTimers {
  intervals = new Map<number, () => void>()
  private n = 0
  setInterval(fn: () => void): unknown {
    this.intervals.set(++this.n, fn)
    return this.n
  }
  clearInterval(h: unknown): void {
    this.intervals.delete(h as number)
  }
  tick(): void {
    for (const fn of [...this.intervals.values()]) fn()
  }
}

function setup(over: Partial<QpDeps> = {}, file?: object) {
  const dir = tmp()
  const filePath = path.join(dir, QP_FILE)
  if (file) fs.writeFileSync(filePath, JSON.stringify({ ...createDefaultQpFile(), ...file }))
  const registered = new Map<string, () => void>()
  const refused = new Set<string>()
  const timers = new FakeTimers()
  const win = { shows: [] as { bounds: Rect; view: QpView }[], updates: [] as QpView[], hides: 0, warmed: 0 }
  const executed: QpAction[] = []
  const errors: string[] = []
  let front: number | null = 4242
  let state = input()
  let failNext: string | null = null
  const others: AppHotkey[] = [{ name: 'the overlay hotkey', accelerator: 'CommandOrControl+Shift+O' }]
  const deps: QpDeps = {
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
    read: () => state,
    execute: async (a) => {
      if (failNext) {
        const m = failNext
        failNext = null
        throw new Error(m)
      }
      executed.push(a)
      // The fake service: the state follows the call, as the real ones do.
      if (a.kind === 'eye') state = { ...state, color: { ...state.color, eyeOn: a.on } }
    },
    window: {
      show: (bounds, view) => win.shows.push({ bounds, view }),
      update: (view) => win.updates.push(view),
      hide: () => win.hides++,
      warm: () => win.warmed++
    },
    displayArea: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
    foreground: () => front,
    push: () => undefined,
    reportError: (m) => errors.push(m),
    timers,
    now: () => new Date('2026-12-07T10:00:00Z'),
    ...over
  }
  const s = new QuickPanelService(deps)
  return {
    s,
    registered,
    refused,
    timers,
    win,
    executed,
    errors,
    others,
    setFront: (pid: number | null) => (front = pid),
    setState: (x: QpInput) => (state = x),
    failNext: (m: string) => (failNext = m),
    lastView: (): QpView | undefined => win.updates.at(-1) ?? win.shows.at(-1)?.view
  }
}

const press = (h: ReturnType<typeof setup>, key: string): void => {
  const cb = h.registered.get(key)
  if (!cb) throw new Error(`${key} is not registered`)
  cb()
}

describe('service: hotkey and clashes', () => {
  it('off by default: nothing registered, and it does not claim its key for the others', () => {
    const h = setup()
    h.s.applyHotkey()
    expect(h.registered.size).toBe(0)
    expect(h.s.ownHotkeysNamed()).toEqual([])
  })

  it('switched on: the key is registered, the window warmed, the key named for the others', () => {
    const h = setup()
    h.s.set({ enabled: true })
    expect([...h.registered.keys()]).toEqual([QP_DEFAULT_HOTKEY])
    expect(h.win.warmed).toBe(1)
    expect(h.s.ownHotkeysNamed()).toEqual([{ name: 'the quick panel key', accelerator: QP_DEFAULT_HOTKEY }])
    expect(h.s.snapshot().hotkeyActive).toBe(true)
  })

  it("corekeys: names the open panel's keys for the core hotkeys' check, only while it is on", () => {
    const h = setup()
    expect(h.s.navKeysNamed()).toEqual([])
    h.s.set({ enabled: true })
    expect(h.s.navKeysNamed().map((k) => k.accelerator)).toEqual(['Up', 'Down', 'Left', 'Right', 'Enter', 'Escape'])
    expect(new Set(h.s.navKeysNamed().map((k) => k.name))).toEqual(new Set(["the quick panel's arrow, Enter and Esc keys (while it is open)"]))
  })

  it('refuses a key another Vizor action uses, and a reserved one', () => {
    const h = setup()
    expect(() => h.s.setHotkey('Ctrl+Shift+O')).toThrow(/already used by the overlay hotkey/)
    expect(() => h.s.setHotkey('Super+Q')).toThrow()
    expect(h.s.snapshot().file.hotkey).toBe(QP_DEFAULT_HOTKEY)
  })

  it('a key Windows refuses is reported; a key taken meanwhile by another feature too', () => {
    const h = setup({}, { enabled: true })
    h.refused.add(QP_DEFAULT_HOTKEY)
    h.s.applyHotkey()
    expect(h.s.snapshot()).toMatchObject({ hotkeyActive: false, hotkeyProblem: expect.stringMatching(/taken by another app/) })
    h.refused.clear()
    h.others.push({ name: 'the voice changer key', accelerator: 'Ctrl+Shift+Q' })
    h.s.applyHotkey()
    expect(h.s.snapshot().hotkeyProblem).toMatch(/already used by the voice changer key/)
  })

  it('warns (but allows) a combination a common program uses', () => {
    const h = setup()
    const snap = h.s.setHotkey('Ctrl+Shift+M')
    expect(snap.hotkeyWarning).toMatch(/Discord/)
    expect(snap.file.hotkey).toBe('Ctrl+Shift+M')
  })

  it('safe mode registers nothing and says why', () => {
    const h = setup({ safeMode: true, hotkeysOff: 'Safe mode: no hotkeys.' }, { enabled: true })
    h.s.applyHotkey()
    expect(h.registered.size).toBe(0)
    expect(h.s.snapshot().hotkeyProblem).toBe('Safe mode: no hotkeys.')
  })

  it('reports its rows to the hotkey registry, with the panel keys it takes while open', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    const rows = quickPanelReports(h.s.snapshot())
    expect(rows).toEqual([expect.objectContaining({ id: 'quickpanel.toggle', feature: 'quickpanel', accelerator: QP_DEFAULT_HOTKEY, enabled: true, problem: null, alsoUses: [...QP_NAV_KEYS] })])
    // The registry finds a clash with another Vizor key.
    const overview = buildOverview(
      [...rows, { id: 'voicefx.toggle', feature: 'voicefx', label: 'x', accelerator: 'CommandOrControl+Shift+Q', scope: 'global', enabled: true, problem: null, settingId: null }],
      [{ accelerator: QP_DEFAULT_HOTKEY, ok: true, at: 0 }],
      false
    )
    const row = overview.rows.find((r) => r.id === 'quickpanel.toggle')
    expect(row).toMatchObject({ registration: 'registered', conflicts: [{ kind: 'duplicate', with: ['voicefx.toggle'] }] })
    expect(quickPanelReports({ ...h.s.snapshot(), file: { ...h.s.snapshot().file, hotkey: null } })).toEqual([])
  })
})

describe('service: open, keys, close', () => {
  it('the hotkey opens without the focus, takes the panel keys, and gives them back on the second press', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    expect(h.win.shows).toHaveLength(1)
    expect(h.win.shows[0]?.view).toMatchObject({ focus: 0, columns: 5, preview: false })
    expect(h.win.shows[0]?.view.tiles).toHaveLength(10)
    expect([...h.registered.keys()].sort()).toEqual([QP_DEFAULT_HOTKEY, ...QP_NAV_KEYS].sort())
    h.timers.tick()
    expect(h.s.snapshot().diag).toMatchObject({ focusKept: true, foregroundBefore: 4242, focusable: false, navRegistered: [...QP_NAV_KEYS] })
    press(h, QP_DEFAULT_HOTKEY)
    expect(h.win.hides).toBe(1)
    expect([...h.registered.keys()]).toEqual([QP_DEFAULT_HOTKEY])
    expect(h.s.snapshot()).toMatchObject({ visible: false, diag: { lastHideReason: 'hotkey' } })
    expect(h.timers.intervals.size).toBe(0)
  })

  it('arrows move the focus, Enter runs the focused tile, Esc closes', async () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    press(h, 'Right')
    expect(h.lastView()?.focus).toBe(1)
    press(h, 'Down')
    expect(h.lastView()?.focus).toBe(6)
    press(h, 'Right') // 7 = eye
    expect(h.lastView()?.tiles[7]?.id).toBe('eye')
    press(h, 'Enter')
    await new Promise((r) => setTimeout(r, 0))
    expect(h.executed).toEqual([{ kind: 'eye', on: true }])
    // The live state is redrawn: eye protection is on now.
    expect(h.lastView()?.tiles[7]).toMatchObject({ on: true, state: 'On' })
    expect(h.lastView()?.message).toEqual({ text: 'Eye protection: done.', tone: 'ok' })
    press(h, 'Escape')
    expect(h.s.snapshot()).toMatchObject({ visible: false, diag: { lastHideReason: 'escape' } })
    expect(h.registered.has('Up')).toBe(false)
  })

  it('a tile that cannot run says why in the panel; a failing service is shown and reported', async () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    await h.s.activate('boost', 'key')
    expect(h.executed).toEqual([])
    expect(h.lastView()?.message).toEqual({ text: 'Boost: Start a game first.', tone: 'error' })
    h.failNext('the colour matrix is busy')
    await h.s.activate('filter', 'mouse')
    expect(h.lastView()?.message).toMatchObject({ tone: 'error', text: expect.stringMatching(/colour matrix is busy/) })
    expect(h.errors).toEqual([expect.stringMatching(/Screen filter from the quick panel failed: the colour matrix is busy/)])
    expect(h.s.snapshot().diag.lastAction).toMatchObject({ tileId: 'filter', kind: 'filter', via: 'mouse', error: 'the colour matrix is busy' })
  })

  it('a tile that is not on the panel, or a closed panel, is refused', async () => {
    const f = createDefaultQpFile()
    const h = setup({}, { enabled: true, tiles: f.tiles.map((x) => (x.id === 'mic' ? { ...x, show: false } : x)) })
    await expect(h.s.activate('eye', 'mouse')).rejects.toThrow(/not open/)
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    await expect(h.s.activate('mic', 'mouse')).rejects.toThrow(/not on the quick panel/)
  })

  it('closes when another window comes to the front, so the keys are not held for a game in the back', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    h.timers.tick()
    expect(h.s.snapshot().visible).toBe(true)
    h.setFront(777)
    h.timers.tick()
    expect(h.s.snapshot()).toMatchObject({ visible: false, diag: { lastHideReason: 'focus-moved' } })
    expect([...h.registered.keys()]).toEqual([QP_DEFAULT_HOTKEY])
  })

  it('redraws only when a state changes (a service changed on its own)', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    h.timers.tick()
    h.timers.tick()
    expect(h.win.updates).toHaveLength(0)
    h.setState(input({ color: { ...input().color, filterOn: true } }))
    h.timers.tick()
    expect(h.win.updates).toHaveLength(1)
    expect(h.lastView()?.tiles.find((x) => x.id === 'filter')).toMatchObject({ on: true })
  })

  it('a panel key Windows refuses is listed, the others still work', () => {
    const h = setup({}, { enabled: true })
    h.refused.add('Enter')
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    expect(h.s.snapshot().diag.navProblems).toEqual([expect.stringMatching(/Enter key/)])
    expect(h.registered.has('Up')).toBe(true)
  })

  it('opened from the page (also in safe mode): no keys taken, stays open when focus is elsewhere, closes from the page or its button', () => {
    const h = setup({ safeMode: true, hotkeysOff: 'Safe mode: no hotkeys.' })
    h.s.openFromPage(true)
    expect(h.win.shows[0]?.view.preview).toBe(true)
    expect(h.registered.size).toBe(0)
    h.setFront(1)
    h.timers.tick()
    h.timers.tick()
    expect(h.s.snapshot().visible).toBe(true)
    h.s.closeFromWindow()
    expect(h.s.snapshot()).toMatchObject({ visible: false, diag: { lastHideReason: 'closed' } })
    h.s.openFromPage(true)
    h.s.openFromPage(false)
    expect(h.win.hides).toBe(2)
  })

  it('switching it off closes an open panel; hidden tiles change the panel at once', () => {
    const h = setup({}, { enabled: true })
    h.s.applyHotkey()
    press(h, QP_DEFAULT_HOTKEY)
    const f = h.s.snapshot().file
    h.s.set({ tiles: f.tiles.map((x) => ({ ...x, show: x.id === 'eye' || x.id === 'filter' })) })
    expect(h.lastView()?.tiles.map((x) => x.id)).toEqual(['eye', 'filter'])
    h.s.set({ enabled: false })
    expect(h.s.snapshot()).toMatchObject({ visible: false, hotkeyActive: false, diag: { lastHideReason: 'turned-off' } })
    expect(h.registered.size).toBe(0)
  })

  it('the snapshot lists every tile live, for the page', () => {
    const h = setup()
    expect(h.s.snapshot().tiles.map((x) => x.id)).toEqual([...QP_TILE_IDS])
  })
})
