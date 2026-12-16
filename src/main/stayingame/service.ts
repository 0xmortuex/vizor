/**
 * stayingame: applies a game's "While this game is in front" switches while one of its processes owns the
 * window in front, and puts everything back the moment that is no longer so (Alt+Tab, the game closing, Vizor
 * quitting). `tick()` runs on a short timer: it also confines the mouse again when Windows reset the clip.
 *
 * What it changes and how it comes back:
 *  - the mouse clip (ClipCursor): freed when the clip is still the one Vizor set (a game's own clip is left alone);
 *  - the Windows keys: a hook on its own thread (./winkey.ts), which ends with the thread;
 *  - the Sticky / Filter / Toggle Keys shortcut flags, for this session only: the flags found are written to
 *    the restore file BEFORE they are changed, written back after, and at the next start after a crash.
 * Safe mode uses MemoryStayBackend: nothing on the PC is touched.
 */
import type { GameProfile } from '../../shared/schemas'
import { STAY_FILE_VERSION, stayOn, withoutShortcuts, type AccessFlags, type StayFile } from '../../shared/stayingame'
import { t } from '../i18n'

/** How often the window in front is checked (and the mouse clip applied again) while a running game has a switch on. */
export const STAY_TICK_MS = 250

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface StayBackend {
  /** The window in front: its process and the monitor it is on (physical pixels). null when there is none. */
  front(): { pid: number; monitor: Rect } | null
  /** Where the mouse may go now (the whole desktop when nothing confines it). */
  readClip(): Rect
  clip(r: Rect | null): void
  readKeys(): AccessFlags
  writeKeys(f: AccessFlags): void
  /** Starts blocking the Windows keys while one of these processes owns the window in front; null stops it. */
  winKey(pids: readonly number[] | null): void
}

export interface StayStore {
  load(): StayFile | null
  save(f: StayFile): void
  clear(): void
}

export interface StayDeps {
  backend: StayBackend
  store: StayStore
  /** The games running now with their PIDs (games recognised only by a shared name are left out by the caller). */
  running: () => { game: GameProfile; pids: readonly number[] }[]
  /** The game has a kernel anti-cheat (the anti-cheat table): its Windows key is never touched. */
  kernelAc: (game: GameProfile) => boolean
  now: () => Date
  log: (line: string) => void
}

interface Want {
  game: GameProfile
  clip: Rect | null
  winKeyPids: readonly number[] | null
  keys: boolean
}

const sameRect = (a: Rect, b: Rect): boolean => a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom
const inside = (a: Rect, b: Rect): boolean => a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom
const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class StayInGameService {
  /** The clip Vizor set last (null: Vizor confines nothing). */
  private clipped: Rect | null = null
  private winKeyFor: string | null = null
  private keysOff: boolean | 'partial' = false
  private frontGame: string | null = null
  /** What the restore file holds (written before each change; the file is read only at start). */
  private file: StayFile | null = null

  constructor(private readonly d: StayDeps) {}

  /** What should be in effect now. Reads the window in front only while a running game has a switch on. */
  private wanted(): Want | null {
    const games = this.d.running().filter((g) => stayOn(g.game.stayInGame) && g.pids.length > 0)
    if (games.length === 0) return null
    const front = this.d.backend.front()
    if (!front) return null
    // shortcut: only the game's own processes count (not a child program that owns the window), upgrade when a game is reported that plays in a child.
    const g = games.find((x) => x.pids.includes(front.pid))
    if (!g) return null
    const c = g.game.stayInGame
    return {
      game: g.game,
      clip: c?.keepMouse === true ? front.monitor : null,
      winKeyPids: c?.noWinKey === true && !this.d.kernelAc(g.game) ? g.pids : null,
      keys: c?.noStickyKeys === true
    }
  }

  /** One step of the timer. Returns what could not be done (each step is tried, the next tick tries again). */
  tick(): string[] {
    let want: Want | null
    try {
      want = this.wanted()
    } catch (err) {
      // The window in front could not be read: nothing is kept changed on a guess.
      return [t('games.stay.err.front', { error: msg(err) }), ...this.sync(null)]
    }
    return this.sync(want)
  }

  /** Everything back as it was (Vizor quitting, the crash handler). Returns what could not be put back. */
  shutdown(): string[] {
    return this.sync(null)
  }

  private sync(want: Want | null): string[] {
    const problems: string[] = []
    const step = (fn: () => void): void => {
      try {
        fn()
      } catch (err) {
        problems.push(msg(err))
      }
    }
    const name = want?.game.name ?? null
    if (name !== this.frontGame) {
      this.d.log(name ? `stayingame: ${name} is in front` : `stayingame: ${this.frontGame} is not in front any more`)
      this.frontGame = name
    }
    step(() => this.syncClip(want?.clip ?? null))
    step(() => this.syncWinKey(want?.winKeyPids ?? null))
    step(() => this.syncKeys(want?.keys === true))
    if (this.file && !this.clipped && !this.keysOff && problems.length === 0) {
      step(() => {
        this.d.store.clear()
        this.file = null
      })
    }
    return problems.map((p) => t('games.stay.err.step', { error: p }))
  }

  private record(patch: Partial<Pick<StayFile, 'keys' | 'clipped'>>): void {
    const next: StayFile = { version: STAY_FILE_VERSION, keys: this.file?.keys ?? null, clipped: this.file?.clipped ?? null, ...patch, savedAt: this.d.now().toISOString() }
    this.d.store.save(next)
    this.file = next
  }

  private syncClip(want: Rect | null): void {
    if (want) {
      // Already inside the monitor (Vizor's clip, the game's own tighter one, or a single-monitor desktop): nothing to do.
      if (inside(this.d.backend.readClip(), want)) return
      if (!this.file?.clipped || !sameRect(this.file.clipped, want)) this.record({ clipped: want })
      this.d.backend.clip(want)
      if (!this.clipped || !sameRect(this.clipped, want)) this.d.log(`stayingame: mouse kept on ${want.left},${want.top} to ${want.right},${want.bottom}`)
      this.clipped = want
      return
    }
    if (!this.clipped) return
    if (sameRect(this.d.backend.readClip(), this.clipped)) this.d.backend.clip(null)
    this.clipped = null
    this.record({ clipped: null })
    this.d.log('stayingame: mouse free')
  }

  private syncWinKey(pids: readonly number[] | null): void {
    const key = pids ? [...pids].sort((a, b) => a - b).join(',') : null
    if (key === this.winKeyFor) return
    this.d.backend.winKey(pids)
    this.winKeyFor = key
  }

  private syncKeys(want: boolean): void {
    if (want === this.keysOff) return
    if (want) {
      // A value a crashed run could not put back at start is the real original, not what is set now.
      const original = this.file?.keys ?? this.d.backend.readKeys()
      this.record({ keys: original })
      // 'partial' until the write is done: one that fails partway (Sticky changed, Filter not) is tried again
      // while the game is in front, and put back on the way out
      this.keysOff = 'partial'
      this.d.backend.writeKeys(withoutShortcuts(original))
      this.keysOff = true
      this.d.log('stayingame: accessibility shortcuts off')
      return
    }
    const original = this.file?.keys
    if (original) this.d.backend.writeKeys(original)
    this.keysOff = false
    this.record({ keys: null })
    this.d.log('stayingame: accessibility shortcuts back')
  }

  /** At start, before the first tick: what a run that ended without putting things back left changed. Raises when it cannot be put back. */
  recoverOnStartup(): string | null {
    const left = this.d.store.load()
    if (!left) return null
    this.file = left
    if (left.keys) this.d.backend.writeKeys(left.keys)
    // only Vizor's own clip: one set since (another app, or Windows resetting it) is left alone
    if (left.clipped && sameRect(this.d.backend.readClip(), left.clipped)) this.d.backend.clip(null)
    this.d.store.clear()
    this.file = null
    return t('games.stay.recovered')
  }
}

/** Safe mode and tests: an in-memory PC. Nothing real is read or changed. */
export class MemoryStayBackend implements StayBackend {
  desktop: Rect = { left: 0, top: 0, right: 3840, bottom: 1080 }
  frontWindow: { pid: number; monitor: Rect } | null = null
  clipRect: Rect | null = null
  keys: AccessFlags = { sticky: 0x1fe, filter: 0x7e, toggle: 0x1e } // Windows' defaults: the shortcuts on, the features off
  winKeyPids: readonly number[] | null = null
  front(): { pid: number; monitor: Rect } | null {
    return this.frontWindow
  }
  readClip(): Rect {
    return this.clipRect ?? this.desktop
  }
  clip(r: Rect | null): void {
    this.clipRect = r
  }
  readKeys(): AccessFlags {
    return { ...this.keys }
  }
  writeKeys(f: AccessFlags): void {
    this.keys = { ...f }
  }
  winKey(pids: readonly number[] | null): void {
    this.winKeyPids = pids
  }
}
