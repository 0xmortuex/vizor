/**
 * Settings › "Tell Vex what I'm playing": the switch (vex-link.json) and the writer of vex-bridge.json.
 *
 * While the switch is on, Vizor looks once a second at what it already knows (the games it sees
 * running, the active scene, OBS recording and streaming; all in memory, nothing is read from the PC
 * for this) and the writer puts it in the file when it changed. Turning the switch off, or quitting
 * Vizor, writes a last state that says nothing is running.
 *
 * Safe mode: the file is never written (Vex on this PC must not follow a test run). The card shows
 * what would have been written.
 *
 * A failure is logged once per new message and shown on the card until a later write works.
 */
import path from 'node:path'
import { createDefaultVexLink, VEXLINK_FILE, VEXLINK_FILE_VERSION, vexLinkFileSchema, type BridgeFile, type VexLinkFile, type VexLinkState } from '../../shared/vexlink'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { pickGame, VexBridgeWriter, type BridgeInput } from './writer'

export const VEXLINK_SPEC: VersionedFileSpec<VexLinkFile> = {
  label: VEXLINK_FILE,
  version: VEXLINK_FILE_VERSION,
  schema: vexLinkFileSchema,
  migrations: {},
  createDefault: createDefaultVexLink
}

/** How often Vizor looks for a change while the switch is on. */
export const POLL_MS = 1000

/** What Vizor knows right now (all in memory). */
export interface VexLinkSource {
  /** The games Vizor sees running, in its own order. */
  running: readonly { name: string; exe: string }[]
  /** The name of the scene that is on, or null. */
  profile: string | null
  /** OBS is connected and streaming. */
  streaming: boolean
  /** OBS is connected and recording. */
  recording: boolean
}

export interface VexLinkDeps {
  /** vex-link.json */
  settingsPath: string
  /** Where Vizor writes vex-bridge.json (its data folder). */
  bridgePath: string
  /** Where Vex reads it (%APPDATA%\vizor\vex-bridge.json). */
  vexPath: string
  safeMode: boolean
  now: () => number
  source: () => VexLinkSource
  log: (line: string) => void
  /** The card's state changed. */
  push: (s: VexLinkState) => void
  /** Tests: the file write, the writer's timers and the look timer. */
  write?: (filePath: string, body: string) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  setInterval?: (fn: () => void, ms: number) => unknown
  clearInterval?: (handle: unknown) => void
}

export class VexLinkService {
  private readonly store: VersionedStore<VexLinkFile>
  private writer: VexBridgeWriter | null = null
  private poll: unknown = null
  private lastExe: string | null = null
  private written: BridgeFile | null = null
  private lastError: string | null = null

  constructor(private readonly d: VexLinkDeps) {
    this.store = VersionedStore.open(d.settingsPath, VEXLINK_SPEC)
  }

  state(): VexLinkState {
    return {
      enabled: this.store.loadError === null && this.store.get().enabled,
      loadError: this.store.loadError,
      safeMode: this.d.safeMode,
      filePath: this.d.bridgePath,
      vexPath: this.d.vexPath,
      vexSees: path.resolve(this.d.bridgePath).toLowerCase() === path.resolve(this.d.vexPath).toLowerCase(),
      written: this.written,
      lastError: this.lastError
    }
  }

  /** Start writing when the switch is on (called once at start). */
  start(): void {
    if (this.store.loadError) this.d.log(`vex link: ${VEXLINK_FILE} could not be read: ${this.store.loadError}`)
    if (this.state().enabled) this.begin()
  }

  setEnabled(on: boolean): VexLinkState {
    this.store.update((f) => ({ ...f, enabled: on })) // raises while the file cannot be read
    if (on) this.begin()
    else this.end()
    return this.changed()
  }

  resetBroken(): VexLinkState {
    this.store.resetBroken()
    this.start()
    return this.changed()
  }

  /** Vizor quits: the last state says nothing is running. The switch is kept. */
  shutdown(): void {
    this.end()
  }

  private changed(): VexLinkState {
    const s = this.state()
    this.d.push(s)
    return s
  }

  private read(): BridgeInput {
    const src = this.d.source()
    const g = pickGame(src.running, this.lastExe)
    this.lastExe = g?.exe ?? null
    return {
      game: g ? { name: g.name, exe: path.win32.basename(g.exe), running: true } : null,
      profile: src.profile,
      streamer: src.streaming,
      capture: src.recording
    }
  }

  private begin(): void {
    if (this.writer !== null) return
    this.lastExe = null
    this.lastError = null
    const writer = new VexBridgeWriter({
      filePath: this.d.bridgePath,
      now: this.d.now,
      read: () => this.read(),
      reportError: (m) => this.failed(m),
      written: (f) => {
        this.written = f
        this.lastError = null
        this.changed()
      },
      // Safe mode: nothing is written to disk; the card shows what would have been.
      ...(this.d.safeMode ? { write: () => undefined } : this.d.write ? { write: this.d.write } : {}),
      ...(this.d.setTimer ? { setTimer: this.d.setTimer } : {}),
      ...(this.d.clearTimer ? { clearTimer: this.d.clearTimer } : {})
    })
    this.writer = writer
    writer.refresh()
    const every =
      this.d.setInterval ??
      ((fn: () => void, ms: number) => {
        const h = setInterval(fn, ms)
        h.unref()
        return h
      })
    this.poll = every(() => writer.refresh(), POLL_MS)
  }

  private end(): void {
    if (this.poll !== null) (this.d.clearInterval ?? ((h: unknown) => clearInterval(h as NodeJS.Timeout)))(this.poll)
    this.poll = null
    const w = this.writer
    this.writer = null
    w?.finish()
  }

  private failed(message: string): void {
    if (message === this.lastError) return
    this.lastError = message
    this.d.log(`vex link: ${message}`)
    this.changed()
  }
}
