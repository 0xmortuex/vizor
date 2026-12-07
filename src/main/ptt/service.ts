/**
 * ptt: push-to-talk for the microphone, behind the IPC channels ptt:* (see src/shared/ptt.ts for what is
 * muted and why). Owns ptt.json and the polling loop.
 *
 *   off (the default)  -> nothing is read, no timer runs, no device is touched;
 *   on                 -> the devices to mute are found, what each had is written to ptt.json, then they are
 *                         muted. The key, mouse button or controller is read every 15 ms (GetAsyncKeyState
 *                         and XInput, read only: the key still reaches the game, and no keyboard hook or
 *                         global shortcut is added). Every 2 s the devices are looked at again (an engine
 *                         started or stopped, a default device changed);
 *   hold mode          -> down: the microphone is on; up: muted again after the release delay (a press
 *                         inside the delay keeps it on);
 *   toggle mode        -> each press switches it;
 *   off, quit          -> every device gets back the mute it had, and ptt.json forgets them;
 *   after a crash      -> `recoverOnStartup` puts back what ptt.json still lists.
 *
 * Every Windows call goes through one queue, so a quick press and release never cross. Everything that
 * touches the system is injected: tests and safe mode use fakes.
 */
import {
  createDefaultPttFile,
  MOUSE_VK,
  padPressed,
  PTT_FILE_VERSION,
  PTT_PAD_RESCAN_MS,
  PTT_POLL_MS,
  PTT_RETARGET_MS,
  pttFileSchema,
  resolveTarget,
  sameTarget,
  type CaptureList,
  type PttBinding,
  type PttFile,
  type PttHeld,
  type PttPatch,
  type PttSnapshot,
  type PttTarget
} from '../../shared/ptt'
import type { PadSource } from '../quickpanel/pad-service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'
import type { CaptureBackend } from './endpoints'

export const PTT_SPEC: VersionedFileSpec<PttFile> = {
  label: 'ptt.json',
  version: PTT_FILE_VERSION,
  schema: pttFileSchema,
  migrations: {},
  createDefault: createDefaultPttFile
}

export interface PttTimers {
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface PttDeps {
  filePath: string
  safeMode: boolean
  backend: CaptureBackend
  /** Is this virtual key (or mouse button) down now. Raises when it cannot be read. */
  keyDown: (vk: number) => boolean
  pads: PadSource
  /** The output Vizor's microphone engine or voice changer sends to now ("CABLE Input ..."), null when neither runs. */
  engineOutput: () => string | null
  /** The short sound (only called when the cue is switched on). */
  cue: (kind: 'talk' | 'mute') => void
  push: (s: PttSnapshot) => void
  reportError: (message: string) => void
  log: (line: string) => void
  timers?: PttTimers
  /** ms clock. */
  now?: () => number
}

const realTimers: PttTimers = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
}

export class PttService {
  private readonly store: VersionedStore<PttFile>
  private readonly timers: PttTimers
  private poll: unknown = null
  private retargetTimer: unknown = null
  private releaseTimer: unknown = null
  private target: PttTarget | null = null
  private problem: string | null = null
  private lastError: string | null = null
  private talking = false
  private wasDown = false
  private running = false
  private padsConnected: number[] = []
  private lastPadScan = -Infinity
  private presses = 0
  private lastSwitchMs: number | null = null
  private writeQueued = false
  private chain: Promise<void> = Promise.resolve()
  private pushedKey = ''

  constructor(private readonly d: PttDeps) {
    this.store = VersionedStore.open(d.filePath, PTT_SPEC)
    this.timers = d.timers ?? realTimers
  }

  private now(): number {
    return this.d.now ? this.d.now() : Date.now()
  }

  snapshot(): PttSnapshot {
    return {
      file: this.store.get(),
      loadError: this.store.loadError,
      safeMode: this.d.safeMode,
      active: this.running && this.target !== null,
      talking: this.talking,
      target: this.target,
      problem: this.problem,
      lastError: this.lastError,
      padsConnected: [...this.padsConnected],
      presses: this.presses,
      lastSwitchMs: this.lastSwitchMs
    }
  }

  private push(): PttSnapshot {
    const s = this.snapshot()
    this.pushedKey = JSON.stringify(s)
    this.d.push(s)
    return s
  }

  private pushIfChanged(): void {
    const s = this.snapshot()
    const key = JSON.stringify(s)
    if (key === this.pushedKey) return
    this.pushedKey = key
    this.d.push(s)
  }

  /** Run `fn` after every Windows call before it. Its error is the caller's to handle. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  /** Wait until every queued Windows call is done (tests). */
  idle(): Promise<void> {
    return this.chain
  }

  // ---- settings ------------------------------------------------------------------------------------

  async set(patch: PttPatch): Promise<PttSnapshot> {
    const before = this.store.get()
    const next = this.store.update((f) => ({ ...f, ...patch }))
    if (before.enabled !== next.enabled) {
      if (next.enabled) await this.start()
      else {
        const problems = await this.stop()
        if (problems.length > 0) throw new Error(problems.join('\n'))
      }
    } else if (next.enabled) {
      if (patch.mode !== undefined || patch.binding !== undefined) {
        // A new key or mode starts from "muted": the old key may still be held.
        this.clearRelease()
        this.wasDown = false
        this.padsConnected = []
        this.lastPadScan = -Infinity
        if (this.talking) this.setTalking(false)
      }
      if (patch.device !== undefined) await this.retarget()
    }
    return this.push()
  }

  async resetBroken(): Promise<PttSnapshot> {
    await this.stop()
    this.store.resetBroken()
    if (this.store.get().enabled) await this.start()
    return this.push()
  }

  /** The recording devices, for the page's device picker. */
  devices(): Promise<CaptureList> {
    return this.enqueue(() => this.d.backend.list())
  }

  // ---- on and off ----------------------------------------------------------------------------------

  /**
   * At app start, before anything else: puts back the mute of every device a crash left muted (ptt.json
   * still lists them), then starts push-to-talk when it is on. Returns the problems, in words.
   */
  async recoverOnStartup(): Promise<string[]> {
    if (this.store.loadError !== null) return []
    const held = this.store.get().held
    let problems: string[] = []
    if (held.length > 0) {
      this.d.log(`ptt: putting back the mute of ${held.length} device(s) left by the last run`)
      problems = await this.enqueue(() => this.releaseAll())
    }
    if (this.store.get().enabled) await this.start()
    return problems
  }

  private async start(): Promise<void> {
    if (this.running) return
    this.running = true
    this.talking = false
    this.wasDown = false
    this.problem = null
    this.lastError = null
    await this.retarget()
    if (!this.running) return
    this.poll = this.timers.setInterval(() => this.tick(), PTT_POLL_MS)
    this.retargetTimer = this.timers.setInterval(() => void this.retarget(), PTT_RETARGET_MS)
    this.push()
  }

  /** Stop reading the key and give every device its mute back. Returns the problems, in words. */
  private async stop(): Promise<string[]> {
    this.running = false
    if (this.poll !== null) this.timers.clearInterval(this.poll)
    if (this.retargetTimer !== null) this.timers.clearInterval(this.retargetTimer)
    this.poll = null
    this.retargetTimer = null
    this.clearRelease()
    this.talking = false
    this.wasDown = false
    this.padsConnected = []
    this.lastPadScan = -Infinity
    const problems = await this.enqueue(() => this.releaseAll())
    this.target = null
    this.problem = null
    this.d.backend.close()
    this.push()
    return problems
  }

  /** On quit: as off, without changing the setting. Returns the problems, in words. */
  async shutdown(): Promise<string[]> {
    if (this.store.loadError !== null) return []
    return this.stop()
  }

  // ---- the devices ---------------------------------------------------------------------------------

  /** Look at the devices again; when the ones to mute changed, give the old ones back and take the new. */
  async retarget(): Promise<void> {
    if (!this.running) return
    await this.enqueue(async () => {
      if (!this.running) return
      let list: CaptureList
      try {
        list = await this.d.backend.list()
      } catch (err) {
        this.setProblem(t('ptt.problem.listFailed', { error: (err as Error).message }))
        return
      }
      const f = this.store.get()
      const r = resolveTarget(f.device, this.d.engineOutput(), list)
      if (!r.ok) {
        // Nothing to mute: what was muted gets its own state back, so the microphone is never left muted.
        if (this.target !== null) await this.releaseExcept([])
        this.target = null
        this.setProblem(r.problem === 'noDefault' ? t('ptt.problem.noDefault') : r.problem === 'cableMissing' ? t('ptt.problem.cableMissing', { name: r.name }) : t('ptt.problem.chosenMissing', { name: r.name }))
        return
      }
      this.problem = null
      if (sameTarget(this.target, r.target)) {
        this.pushIfChanged()
        return
      }
      const keep = r.target.devices.map((x) => x.id)
      if (this.target !== null) await this.releaseExcept(keep)
      // What each new device has now is written down before it is first muted.
      const known = new Set(this.store.get().held.map((h) => h.id))
      const add: PttHeld[] = []
      for (const dev of r.target.devices) {
        if (known.has(dev.id)) continue
        const now = list.devices.find((x) => x.id === dev.id)
        if (now) add.push({ id: dev.id, name: dev.name, muted: now.muted })
      }
      if (add.length > 0) this.store.update((file) => ({ ...file, held: [...file.held, ...add] }))
      this.target = r.target
      this.d.log(`ptt: muting ${r.target.devices.map((x) => x.name).join(', ')} (${r.target.reason})`)
      await this.writeNow()
    })
    this.pushIfChanged()
  }

  private setProblem(message: string): void {
    if (this.problem !== message) {
      this.d.log(`ptt: ${message}`)
      this.d.reportError(message)
    }
    this.problem = message
    this.pushIfChanged()
  }

  /** Give back every held device not in `keep`. Inside the queue. Returns the problems. */
  private async releaseExcept(keep: readonly string[]): Promise<string[]> {
    const problems: string[] = []
    const left: PttHeld[] = []
    for (const h of this.store.get().held) {
      if (keep.includes(h.id)) {
        left.push(h)
        continue
      }
      try {
        await this.d.backend.setMute(h.id, h.muted)
        this.d.log(`ptt: ${h.name} put back (${h.muted ? 'muted' : 'not muted'})`)
      } catch (err) {
        // Kept in the file: tried again when push-to-talk is turned off or at the next start.
        left.push(h)
        problems.push(t('ptt.err.restore', { name: h.name, error: (err as Error).message }))
      }
    }
    if (left.length !== this.store.get().held.length) this.store.update((f) => ({ ...f, held: left }))
    for (const p of problems) this.d.log(`ptt: ${p}`)
    if (problems.length > 0) this.lastError = problems.join(' ')
    return problems
  }

  private releaseAll(): Promise<string[]> {
    return this.releaseExcept([])
  }

  // ---- talking -------------------------------------------------------------------------------------

  private setTalking(on: boolean): void {
    if (this.talking === on) return
    this.talking = on
    if (on) this.presses++
    if (this.store.get().cue) {
      try {
        this.d.cue(on ? 'talk' : 'mute')
      } catch (err) {
        this.lastError = t('ptt.err.cue', { error: (err as Error).message })
      }
    }
    this.requestWrite()
    this.pushIfChanged()
  }

  private requestWrite(): void {
    if (this.writeQueued) return
    this.writeQueued = true
    void this.enqueue(async () => {
      this.writeQueued = false
      await this.writeNow()
    })
  }

  /** Every target device to the state wanted now (muted unless talking). Inside the queue. */
  private async writeNow(): Promise<void> {
    const target = this.target
    if (!target || !this.running) return
    const muted = !this.talking
    const started = this.now()
    try {
      for (const dev of target.devices) await this.d.backend.setMute(dev.id, muted)
      this.lastSwitchMs = this.now() - started
    } catch (err) {
      const message = t('ptt.err.switch', { error: (err as Error).message })
      if (this.lastError !== message) this.d.reportError(message)
      this.lastError = message
      this.d.log(`ptt: ${message}`)
    }
    this.pushIfChanged()
  }

  private clearRelease(): void {
    if (this.releaseTimer !== null) this.timers.clearTimeout(this.releaseTimer)
    this.releaseTimer = null
  }

  // ---- reading the key -----------------------------------------------------------------------------

  private isDown(b: PttBinding): boolean {
    if (b.kind === 'key') return this.d.keyDown(b.vk)
    if (b.kind === 'mouse') return this.d.keyDown(MOUSE_VK[b.button])
    const now = this.now()
    if (now - this.lastPadScan >= PTT_PAD_RESCAN_MS) {
      this.lastPadScan = now
      const found: number[] = []
      let down = false
      for (let slot = 0; slot < 4; slot++) {
        const p = this.d.pads.read(slot)
        if (!p) continue
        found.push(slot)
        if (padPressed(b.button, p)) down = true
      }
      if (found.join(',') !== this.padsConnected.join(',')) {
        this.padsConnected = found
        this.pushIfChanged()
      }
      return down
    }
    let down = false
    const still: number[] = []
    for (const slot of this.padsConnected) {
      const p = this.d.pads.read(slot)
      if (!p) continue
      still.push(slot)
      if (padPressed(b.button, p)) down = true
    }
    this.padsConnected = still
    return down
  }

  /** One read of the key (every 15 ms while on). */
  tick(): void {
    if (!this.running || this.target === null) return
    const f = this.store.get()
    let down: boolean
    try {
      down = this.isDown(f.binding)
    } catch (err) {
      const message = t('ptt.err.input', { error: (err as Error).message })
      this.d.log(`ptt: ${message}`)
      if (this.lastError !== message) this.d.reportError(message)
      this.lastError = message
      down = false
    }
    if (f.mode === 'hold') {
      if (down) {
        this.clearRelease()
        if (!this.talking) this.setTalking(true)
      } else if (this.talking && this.releaseTimer === null) {
        if (f.releaseDelayMs === 0) this.setTalking(false)
        else
          this.releaseTimer = this.timers.setTimeout(() => {
            this.releaseTimer = null
            this.setTalking(false)
          }, f.releaseDelayMs)
      }
    } else if (down && !this.wasDown) this.setTalking(!this.talking)
    this.wasDown = down
  }
}
