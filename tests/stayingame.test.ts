/**
 * stayingame: the apply / put-back state machine with an in-memory PC (no real mouse, hook or setting).
 */
import { describe, expect, it } from 'vitest'
import { MemoryStayBackend, StayInGameService, type Rect } from '../src/main/stayingame/service'
import { gameProfileSchema, type GameProfile } from '../src/shared/schemas'
import { stayFileSchema, withoutShortcuts, type StayChoice, type StayFile } from '../src/shared/stayingame'

const MONITOR: Rect = { left: 1920, top: 0, right: 3840, bottom: 1080 }
const DEFAULT_KEYS = { sticky: 0x1fe, filter: 0x7e, toggle: 0x1e }

function game(stay: StayChoice | undefined, id = 'apex'): GameProfile {
  return gameProfileSchema.parse({
    id,
    name: id === 'apex' ? 'Apex Legends' : 'VALORANT',
    exe: `${id}.exe`,
    bypassProfileId: null,
    boost: { enabled: false, auto: false, closeApps: [], suspendApps: [], raisePriority: false, powerPlan: 'none', relaunchClosed: false },
    gammaPreset: 'off',
    overlay: false,
    ...(stay ? { stayInGame: stay } : {})
  })
}

function setup(opts: { stay?: StayChoice; kernel?: boolean; file?: StayFile } = {}) {
  const pc = new MemoryStayBackend()
  let fronts = 0
  const front = pc.front.bind(pc)
  pc.front = () => {
    fronts++
    return front()
  }
  let file: StayFile | null = opts.file ?? null
  const running: { game: GameProfile; pids: number[] }[] = [{ game: game(opts.stay ?? { keepMouse: true, noWinKey: true, noStickyKeys: true }), pids: [100, 101] }]
  const log: string[] = []
  const svc = new StayInGameService({
    backend: pc,
    store: {
      load: () => file,
      save: (f) => {
        file = stayFileSchema.parse(f)
      },
      clear: () => {
        file = null
      }
    },
    running: () => running,
    kernelAc: () => opts.kernel === true,
    now: () => new Date('2026-12-16T12:00:00Z'),
    log: (l) => log.push(l)
  })
  const inFront = (): void => {
    pc.frontWindow = { pid: 101, monitor: MONITOR }
  }
  const away = (): void => {
    pc.frontWindow = { pid: 999, monitor: { left: 0, top: 0, right: 1920, bottom: 1080 } }
  }
  return { pc, svc, running, inFront, away, file: () => file, fronts: () => fronts, log }
}

describe('stayingame: while the game is in front', () => {
  it('does nothing, and reads no window, while no running game has a switch on', () => {
    const s = setup({ stay: {} })
    s.inFront()
    expect(s.svc.tick()).toEqual([])
    expect(s.fronts()).toBe(0)
    expect(s.pc.clipRect).toBeNull()
    expect(s.pc.winKeyPids).toBeNull()
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.file()).toBeNull()
  })

  it('applies all three while the game is in front, writing the originals first', () => {
    const s = setup()
    s.inFront()
    expect(s.svc.tick()).toEqual([])
    expect(s.pc.clipRect).toEqual(MONITOR)
    expect(s.pc.winKeyPids).toEqual([100, 101])
    expect(s.pc.keys).toEqual(withoutShortcuts(DEFAULT_KEYS))
    expect(s.pc.keys).toEqual({ sticky: 0x1f2, filter: 0x72, toggle: 0x12 })
    expect(s.file()).toMatchObject({ keys: DEFAULT_KEYS, clipped: MONITOR })
  })

  it('puts everything back the moment another window is in front (Alt+Tab), and again when the game comes back', () => {
    const s = setup()
    s.inFront()
    s.svc.tick()
    s.away()
    expect(s.svc.tick()).toEqual([])
    expect(s.pc.clipRect).toBeNull()
    expect(s.pc.winKeyPids).toBeNull()
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.file()).toBeNull()
    s.inFront()
    s.svc.tick()
    expect(s.pc.clipRect).toEqual(MONITOR)
    expect(s.pc.keys).toEqual(withoutShortcuts(DEFAULT_KEYS))
  })

  it('puts everything back when the game closes', () => {
    const s = setup()
    s.inFront()
    s.svc.tick()
    s.running.length = 0
    s.svc.tick()
    expect(s.pc.clipRect).toBeNull()
    expect(s.pc.winKeyPids).toBeNull()
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.file()).toBeNull()
  })

  it('confines the mouse again after Windows reset the clip', () => {
    const s = setup({ stay: { keepMouse: true } })
    s.inFront()
    s.svc.tick()
    s.pc.clipRect = null // e.g. after Ctrl+Alt+Del
    s.svc.tick()
    expect(s.pc.clipRect).toEqual(MONITOR)
  })

  it("leaves the game's own tighter clip alone, and does not free it", () => {
    const s = setup({ stay: { keepMouse: true } })
    const own = { left: 2000, top: 100, right: 3000, bottom: 900 }
    s.pc.clipRect = own
    s.inFront()
    s.svc.tick()
    expect(s.pc.clipRect).toEqual(own)
    s.away()
    s.svc.tick()
    expect(s.pc.clipRect).toEqual(own)
  })

  it('never turns off the Windows key for a game with a kernel anti-cheat', () => {
    const s = setup({ kernel: true })
    s.inFront()
    s.svc.tick()
    expect(s.pc.winKeyPids).toBeNull()
    expect(s.pc.clipRect).toEqual(MONITOR)
  })

  it('leaves Sticky Keys alone when the person has it turned on', () => {
    const s = setup({ stay: { noStickyKeys: true } })
    s.pc.keys = { sticky: 0x1ff, filter: 0x7e, toggle: 0x1e }
    s.inFront()
    s.svc.tick()
    expect(s.pc.keys).toEqual({ sticky: 0x1ff, filter: 0x72, toggle: 0x12 })
  })

  it('shutdown (quit, crash handler) puts everything back', () => {
    const s = setup()
    s.inFront()
    s.svc.tick()
    expect(s.svc.shutdown()).toEqual([])
    expect(s.pc.clipRect).toBeNull()
    expect(s.pc.winKeyPids).toBeNull()
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.file()).toBeNull()
  })

  it('a failed write is reported, keeps the original on file, and is tried again', () => {
    const s = setup({ stay: { noStickyKeys: true } })
    const write = s.pc.writeKeys.bind(s.pc)
    let fail = true
    s.pc.writeKeys = (f) => {
      if (fail) throw new Error('access denied')
      write(f)
    }
    s.inFront()
    expect(s.svc.tick()).toEqual(['While a game is in front: access denied'])
    expect(s.file()).toMatchObject({ keys: DEFAULT_KEYS })
    fail = false
    expect(s.svc.tick()).toEqual([])
    expect(s.pc.keys).toEqual(withoutShortcuts(DEFAULT_KEYS))
  })

  it('a window in front that cannot be read puts everything back and says so', () => {
    const s = setup()
    s.inFront()
    s.svc.tick()
    s.pc.front = () => {
      throw new Error('GetForegroundWindow failed')
    }
    expect(s.svc.tick()).toEqual(['Could not read which window is in front: GetForegroundWindow failed'])
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.pc.clipRect).toBeNull()
  })
})

describe('stayingame: after a crash', () => {
  it('puts back what the last run left changed, then forgets it', () => {
    const s = setup({ file: { version: 1, keys: DEFAULT_KEYS, clipped: MONITOR, savedAt: '2026-12-16T11:00:00Z' } })
    s.pc.keys = withoutShortcuts(DEFAULT_KEYS)
    s.pc.clipRect = MONITOR
    expect(s.svc.recoverOnStartup()).toMatch(/Put back/)
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.pc.clipRect).toBeNull()
    expect(s.file()).toBeNull()
    expect(s.svc.recoverOnStartup()).toBeNull()
  })

  it('leaves a clip another app set since the crash alone', () => {
    const s = setup({ file: { version: 1, keys: null, clipped: MONITOR, savedAt: '2026-12-16T11:00:00Z' } })
    const other = { left: 10, top: 10, right: 500, bottom: 500 }
    s.pc.clipRect = other
    s.svc.recoverOnStartup()
    expect(s.pc.clipRect).toEqual(other)
  })

  it('a write of the shortcuts that fails partway is still put back on the way out', () => {
    const s = setup({ stay: { noStickyKeys: true } })
    const write = s.pc.writeKeys.bind(s.pc)
    s.pc.writeKeys = (f) => {
      s.pc.keys = { ...s.pc.keys, sticky: f.sticky } // Sticky Keys changed, then Filter Keys refused
      throw new Error('refused')
    }
    s.inFront()
    s.svc.tick()
    s.pc.writeKeys = write
    s.away()
    s.svc.tick()
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
  })

  it('when the put-back failed at start, the next change still keeps the real original', () => {
    const s = setup({ stay: { noStickyKeys: true }, file: { version: 1, keys: DEFAULT_KEYS, clipped: null, savedAt: '2026-12-16T11:00:00Z' } })
    s.pc.keys = withoutShortcuts(DEFAULT_KEYS)
    const write = s.pc.writeKeys.bind(s.pc)
    s.pc.writeKeys = () => {
      throw new Error('busy')
    }
    expect(() => s.svc.recoverOnStartup()).toThrow('busy')
    s.pc.writeKeys = write
    s.inFront()
    s.svc.tick()
    s.away()
    s.svc.tick()
    expect(s.pc.keys).toEqual(DEFAULT_KEYS)
    expect(s.file()).toBeNull()
  })
})

describe('stayingame: the shortcut flags', () => {
  it('clears only the shortcut and its question, and only for a feature that is off', () => {
    expect(withoutShortcuts({ sticky: 0x1fe, filter: 0x7e, toggle: 0x1e })).toEqual({ sticky: 0x1f2, filter: 0x72, toggle: 0x12 })
    expect(withoutShortcuts({ sticky: 0x1ff, filter: 0x7f, toggle: 0x1f })).toEqual({ sticky: 0x1ff, filter: 0x7f, toggle: 0x1f })
  })
})
