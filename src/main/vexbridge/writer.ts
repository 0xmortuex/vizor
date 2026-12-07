/**
 * The Vex bridge file: one small JSON file that tells the Vex browser what Vizor is doing.
 *
 * The contract is Vex's `docs/gcc-bridge.md` (version 1; summed up in docs/vex-bridge.md). Vizor only
 * writes; Vex only reads. Nothing here touches a game or any other process: the input is Vizor's own
 * record of the games it sees and of OBS.
 *
 * - The file is `<data dir>\vex-bridge.json`, at most 64 KB, written atomically (a temp file beside
 *   it, then renamed over it).
 * - The first look writes the file as it is now (so a file left by an earlier run never stands).
 *   After that it is written when something in it CHANGED, at most once a second (a change inside
 *   that second is written when the second is up), and refreshed every 30 s while a game runs or a
 *   streamer / capture flag is on, so Vex does not take a running game for a crash (a file older than
 *   2 minutes means "Vizor is not running" to Vex).
 * - `finish()` (the switch turned off, or Vizor quits) writes a last state that says nothing is
 *   running, nothing is shared and nothing is recorded. Vex then puts its own modes back at once
 *   instead of waiting for the file to age out.
 * - A failed write is reported (never swallowed) and tried again at the next look.
 */
import path from 'node:path'
import { writeTextFileAtomic } from '../json-file'
import { t } from '../i18n'
import { BRIDGE_VERSION, MAX_BRIDGE_BYTES, MAX_RECENT_CLIPS, bridgeFileSchema, type BridgeClip, type BridgeFile, type BridgeGame } from '../../shared/vexlink'

/** The least time between two writes. */
export const MIN_WRITE_GAP_MS = 1000
/** While something is on, how often the file is refreshed (Vex calls it stale after 2 minutes). */
export const REFRESH_MS = 30_000

/** What Vizor knows right now. Absent fields are left out of the file. */
export interface BridgeInput {
  game: BridgeGame | null
  profile?: string | null
  streamer?: boolean
  capture?: boolean
  /** Absolute path of the folder clips are saved in. */
  clipsDir?: string | null
  recentClips?: readonly BridgeClip[]
}

/** What `finish()` writes: Vizor is no longer handling anything. */
export const NOTHING_RUNNING: BridgeInput = { game: null, streamer: false, capture: false }

/** The file for this input at this time. Throws a sentence for an input the contract does not allow. */
export function buildBridge(input: BridgeInput, nowMs: number): BridgeFile {
  const out: BridgeFile = { version: BRIDGE_VERSION, updatedAt: new Date(nowMs).toISOString(), game: input.game ? { name: input.game.name, exe: input.game.exe, running: input.game.running } : null }
  if (input.profile) out.profile = input.profile
  if (input.streamer !== undefined) out.streamer = input.streamer
  if (input.capture !== undefined) out.capture = input.capture
  if (input.clipsDir) {
    if (!path.win32.isAbsolute(input.clipsDir)) throw new Error(t('vexlink.err.clipsDir'))
    out.clipsDir = input.clipsDir
  }
  if (input.recentClips) {
    // Newest last, at most 50: the newest are kept.
    out.recentClips = input.recentClips.slice(-MAX_RECENT_CLIPS).map((c) => ({ ...c, at: Number.isNaN(Date.parse(c.at)) ? c.at : new Date(c.at).toISOString() }))
  }
  const parsed = bridgeFileSchema.safeParse(out)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new Error(t('vexlink.err.input', { problem: issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : '?' }))
  }
  const bytes = Buffer.byteLength(JSON.stringify(parsed.data), 'utf8')
  if (bytes > MAX_BRIDGE_BYTES) throw new Error(t('vexlink.err.tooBig', { bytes, max: MAX_BRIDGE_BYTES }))
  return parsed.data
}

/** Does this say something is going on that Vex must keep hearing about? */
export function isActive(f: BridgeFile): boolean {
  return f.game?.running === true || f.streamer === true || f.capture === true
}

/** The file without its time: two files with the same signature say the same thing. */
export function signature(f: BridgeFile): string {
  return JSON.stringify({ ...f, updatedAt: '' })
}

/**
 * The game to report when several run: the one reported last while it still runs (so the file does not
 * flip between two games), else the first one Vizor lists.
 */
export function pickGame<G extends { exe: string }>(running: readonly G[], lastExe: string | null): G | null {
  if (lastExe !== null) {
    const same = running.find((g) => g.exe.toLowerCase() === lastExe.toLowerCase())
    if (same) return same
  }
  return running[0] ?? null
}

export interface WriterDeps {
  /** Full path of vex-bridge.json. */
  filePath: string
  now: () => number
  /** What Vizor knows right now. */
  read: () => BridgeInput
  /** A failure to build or write the file: shown to the owner and logged, never swallowed. */
  reportError: (message: string) => void
  /** A file was written. */
  written: (file: BridgeFile) => void
  /** Atomic write; defaults to a temp file beside it and a rename. */
  write?: (filePath: string, body: string) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export class VexBridgeWriter {
  private lastSig: string | null = null
  private lastWriteAt = 0
  private lastActive = false
  private wroteSomething = false
  private pending: unknown = null
  private refreshTimer: unknown = null
  private stopped = false
  private readonly write: (filePath: string, body: string) => void
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void

  constructor(private readonly d: WriterDeps) {
    this.write = d.write ?? writeTextFileAtomic
    this.setTimer =
      d.setTimer ??
      ((fn, ms) => {
        const timer = setTimeout(fn, ms)
        timer.unref()
        return timer
      })
    this.clearTimer = d.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout))
  }

  /** Something may have changed: write the file if it says something new. */
  refresh(): void {
    if (this.stopped) return
    this.flush()
  }

  /**
   * The switch was turned off or Vizor quits: when this writer wrote the file, a last write says
   * nothing is running (at once, even inside the second). Nothing is written after this.
   */
  finish(): void {
    if (this.stopped) return
    this.stopped = true
    this.cancelTimers()
    if (!this.wroteSomething) return
    let file: BridgeFile
    try {
      file = buildBridge(NOTHING_RUNNING, this.d.now())
    } catch (err) {
      this.d.reportError((err as Error).message)
      return
    }
    if (signature(file) === this.lastSig) return
    this.put(file, signature(file), false)
  }

  private cancelTimers(): void {
    if (this.pending !== null) this.clearTimer(this.pending)
    if (this.refreshTimer !== null) this.clearTimer(this.refreshTimer)
    this.pending = null
    this.refreshTimer = null
  }

  private build(): BridgeFile | null {
    try {
      return buildBridge(this.d.read(), this.d.now())
    } catch (err) {
      this.d.reportError((err as Error).message)
      return null
    }
  }

  /** Writes now, or when the second since the last write is up. */
  private flush(): void {
    const file = this.build()
    if (file === null) return
    const sig = signature(file)
    const active = isActive(file)
    if (sig === this.lastSig) {
      this.arm(active)
      return
    }
    const gap = this.d.now() - this.lastWriteAt
    if (this.lastSig !== null && gap < MIN_WRITE_GAP_MS) {
      // A change inside the second: written when the second is up.
      if (this.pending === null) {
        this.pending = this.setTimer(() => {
          this.pending = null
          this.refresh()
        }, MIN_WRITE_GAP_MS - gap)
      }
      return
    }
    this.put(file, sig, active)
  }

  private put(file: BridgeFile, sig: string, active: boolean): void {
    try {
      this.write(this.d.filePath, JSON.stringify(file))
    } catch (err) {
      // Not recorded as written: the next look tries again.
      this.d.reportError(t('vexlink.err.write', { path: this.d.filePath, error: (err as Error).message }))
      this.arm(active)
      return
    }
    this.lastSig = sig
    this.lastWriteAt = this.d.now()
    this.lastActive = active
    this.wroteSomething = true
    this.d.written(file)
    this.arm(active)
  }

  /** While something is on the file is refreshed; when it goes off, the last write already said so. */
  private arm(active: boolean): void {
    if (this.stopped) return
    if (!active) {
      if (this.refreshTimer !== null) this.clearTimer(this.refreshTimer)
      this.refreshTimer = null
      return
    }
    if (this.refreshTimer !== null) return
    this.refreshTimer = this.setTimer(() => {
      this.refreshTimer = null
      this.heartbeat()
    }, REFRESH_MS)
  }

  /** The same words, a new time, so Vex does not call a running game stale. */
  private heartbeat(): void {
    if (this.stopped) return
    const file = this.build()
    if (file === null) {
      this.arm(this.lastActive)
      return
    }
    const sig = signature(file)
    if (sig !== this.lastSig) {
      this.flush()
      return
    }
    if (!isActive(file)) {
      this.arm(false)
      return
    }
    this.put(file, sig, true)
  }
}
