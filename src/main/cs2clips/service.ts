/**
 * cs2clips: Settings › CS2 kill clips. Keeps cs2clips.json, finds CS2, installs / removes the GSI cfg
 * file, runs the 127.0.0.1 listener while the feature is on, counts the person's own kills and, after the
 * delay, saves OBS's replay buffer through the OBS service (Vizor records nothing itself).
 *
 * Safe mode: the cfg file is kept in memory, no port is opened, and a fake GSI feed sends test kills.
 */
import { randomBytes, randomInt } from 'node:crypto'
import {
  CS2CLIPS_FILE,
  CS2CLIPS_FILE_VERSION,
  CS2CLIPS_MAX_CLIPS,
  GSI_PORT_MAX,
  GSI_PORT_MIN,
  clipsBetween,
  createDefaultCs2ClipsFile,
  cs2ClipsFileSchema,
  cs2ClipsPatchSchema,
  gsiCfgText,
  type Cs2CfgState,
  type Cs2Clip,
  type Cs2ClipsFile,
  type Cs2ClipsPatch,
  type Cs2ClipsState
} from '../../shared/cs2clips'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'
import { cfgPathIn, cfgState, installCfg, removeCfg, type CfgFs } from './cfg'
import { KillCounter, KillMerger, type GsiFrame } from './gsi'

export const CS2CLIPS_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {}

export const CS2CLIPS_SPEC: VersionedFileSpec<Cs2ClipsFile> = {
  label: CS2CLIPS_FILE,
  version: CS2CLIPS_FILE_VERSION,
  schema: cs2ClipsFileSchema,
  migrations: CS2CLIPS_MIGRATIONS,
  createDefault: createDefaultCs2ClipsFile
}

/** How long after a save OBS's "clip saved" (with its file) is matched to the kill clip. */
const PATH_WAIT_MS = 15000

/** The listener (the real HTTP one, or safe mode's that opens nothing). */
export interface GsiListenerLike {
  listen(port: number): Promise<number>
  close(): void
}

export interface Cs2ClipsDeps {
  filePath: string
  safeMode: boolean
  cfgFs: CfgFs
  /** CS2's cfg folder, or null when CS2 is not installed. Raises when Steam's files cannot be read. */
  findCfgDir: () => Promise<string | null>
  listener: (token: string, frame: (f: GsiFrame) => void, refused: (reason: string) => void) => GsiListenerLike
  obs: {
    /** Save OBS's replay buffer; raises with the reason in words. */
    saveClip(): Promise<void>
    status(): { connected: boolean; replayBuffer: boolean | null }
  }
  /** Every clip OBS saved (its file). */
  onObsClip: (fn: (path: string) => void) => void
  push: (s: Cs2ClipsState) => void
  /** The "clip saved" toast. */
  notify: (title: string, body: string) => void
  /** A failure nobody watched happen (in a game): a toast / the dashboard. */
  reportError: (message: string) => void
  log: (line: string) => void
  now?: () => number
  schedule?: (fn: () => void, ms: number) => unknown
  cancel?: (handle: unknown) => void
}

export class Cs2ClipsService {
  private readonly store: VersionedStore<Cs2ClipsFile>
  private readonly counter = new KillCounter()
  private readonly merger: KillMerger<unknown>
  private listener: GsiListenerLike | null = null
  private listening = false
  private listenError: string | null = null
  private cfgDir: string | null = null
  private findError: string | null = null
  private lastSeenAt: string | null = null
  private lastMap: string | null = null
  /** The save waiting for OBS to name its file (OBS may name it before or after the save request returns). */
  private awaiting: { id: string | null; path: string | null; until: number } | null = null
  private readonly now: () => number

  constructor(private readonly d: Cs2ClipsDeps) {
    this.store = VersionedStore.open(d.filePath, CS2CLIPS_SPEC)
    this.now = d.now ?? Date.now
    const schedule = d.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
    const cancel = d.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>))
    this.merger = new KillMerger<unknown>({
      delayMs: () => this.store.get().delayMs,
      schedule: (fn, ms) => schedule(fn, ms),
      cancel: (h) => cancel(h),
      fire: (kills) => void this.fire(kills)
    })
    d.onObsClip((p) => this.obsSaved(p))
  }

  // ---- reading --------------------------------------------------------------------------------

  private cfgPath(): string | null {
    return this.cfgDir === null ? null : cfgPathIn(this.cfgDir)
  }

  private cfgNow(): Cs2CfgState {
    const p = this.cfgPath()
    if (p === null) return 'absent'
    return cfgState(this.d.cfgFs, p, this.store.get().installed)
  }

  private installedNow(): Cs2ClipsState['installed'] {
    const installed = this.store.get().installed
    if (installed === null) return null
    try {
      return { path: installed.path, file: cfgState(this.d.cfgFs, installed.path, installed) }
    } catch (err) {
      this.d.log(`cs2clips: the installed cfg file could not be read: ${(err as Error).message}`)
      return { path: installed.path, file: null }
    }
  }

  state(): Cs2ClipsState {
    const f = this.store.get()
    const obs = this.d.obs.status()
    let cfg: Cs2CfgState = 'absent'
    try {
      cfg = this.cfgNow()
    } catch (err) {
      this.d.log(`cs2clips: the cfg file could not be read: ${(err as Error).message}`)
      this.findError = (err as Error).message
    }
    return {
      enabled: f.enabled,
      delayMs: f.delayMs,
      onlyMulti: f.onlyMulti,
      loadError: this.store.loadError,
      cfgDir: this.cfgDir,
      findError: this.findError,
      cfg,
      cfgPath: this.cfgPath(),
      installed: this.installedNow(),
      listening: this.listening,
      listenError: this.listenError,
      port: f.gsi?.port ?? null,
      obsConnected: obs.connected,
      replayBuffer: obs.replayBuffer,
      lastSeenAt: this.lastSeenAt,
      pendingKills: this.merger.pending,
      recent: [...f.clips].reverse().slice(0, 10),
      safeMode: this.d.safeMode
    }
  }

  private changed(): Cs2ClipsState {
    const s = this.state()
    this.d.push(s)
    return s
  }

  private guard(): void {
    if (this.store.loadError) throw new Error(t('cs2clips.err.broken', { error: this.store.loadError }))
  }

  // ---- start, settings ---------------------------------------------------------------------------

  /** Look for CS2 and listen when the feature is on and the file is installed. */
  async start(): Promise<void> {
    await this.refresh()
    await this.applyListener()
    this.changed()
  }

  /** Look for CS2 again. A failure is kept for the card (and logged), not raised. */
  async refresh(): Promise<Cs2ClipsState> {
    try {
      this.cfgDir = await this.d.findCfgDir()
      this.findError = null
    } catch (err) {
      this.cfgDir = null
      this.findError = (err as Error).message
      this.d.log(`cs2clips: CS2 could not be looked for: ${this.findError}`)
    }
    return this.changed()
  }

  async update(patch: Cs2ClipsPatch): Promise<Cs2ClipsState> {
    this.guard()
    const p = cs2ClipsPatchSchema.parse(patch)
    this.store.update((f) => ({ ...f, ...p }))
    if (p.enabled === false) {
      this.merger.clear()
      this.counter.reset()
    }
    await this.applyListener()
    return this.changed()
  }

  async resetBroken(): Promise<Cs2ClipsState> {
    this.store.resetBroken()
    await this.applyListener()
    return this.changed()
  }

  shutdown(): void {
    this.merger.clear()
    this.stopListener()
  }

  // ---- the cfg file -------------------------------------------------------------------------------

  /** Write gamestate_integration_vizor.cfg into CS2's cfg folder. Raises when CS2 was not found. */
  async install(): Promise<Cs2ClipsState> {
    this.guard()
    await this.refresh()
    if (this.findError !== null) throw new Error(t('cs2clips.err.find', { error: this.findError }))
    const file = this.cfgPath()
    if (file === null) throw new Error(t('cs2clips.err.noCs2'))
    const gsi = this.store.get().gsi ?? { port: randomInt(GSI_PORT_MIN, GSI_PORT_MAX + 1), token: randomBytes(16).toString('hex') }
    const installed = installCfg(this.d.cfgFs, file, gsiCfgText(gsi.port, gsi.token))
    this.store.update((f) => ({ ...f, gsi, installed }))
    this.d.log(`cs2clips: wrote ${file} (port ${gsi.port})${this.d.safeMode ? ' [safe mode: in memory]' : ''}`)
    this.stopListener()
    await this.applyListener()
    return this.changed()
  }

  /** Delete exactly the file Vizor wrote, and forget its port and token. */
  async remove(): Promise<Cs2ClipsState> {
    this.guard()
    const installed = this.store.get().installed
    if (installed === null) throw new Error(t('cs2clips.err.nothingInstalled'))
    removeCfg(this.d.cfgFs, installed)
    this.store.update((f) => ({ ...f, gsi: null, installed: null }))
    this.d.log(`cs2clips: removed ${installed.path}${this.d.safeMode ? ' [safe mode: in memory]' : ''}`)
    this.merger.clear()
    this.counter.reset()
    this.stopListener()
    await this.applyListener()
    return this.changed()
  }

  // ---- the listener --------------------------------------------------------------------------------

  private stopListener(): void {
    this.listener?.close()
    this.listener = null
    this.listening = false
  }

  /** Listen exactly while the feature is on and the file is installed. A port that cannot be used is shown on the card. */
  private async applyListener(): Promise<void> {
    const f = this.store.get()
    const want = f.enabled && f.gsi !== null && f.installed !== null
    if (!want) {
      this.stopListener()
      this.listenError = null
      return
    }
    if (this.listener !== null || f.gsi === null) return
    const l = this.d.listener(
      f.gsi.token,
      (frame) => this.frame(frame),
      (reason) => this.d.log(`cs2clips: a post was refused (${reason})`)
    )
    this.listener = l
    try {
      await l.listen(f.gsi.port)
      this.listening = true
      this.listenError = null
      this.d.log(`cs2clips: listening on 127.0.0.1:${f.gsi.port}`)
    } catch (err) {
      this.listener = null
      this.listening = false
      this.listenError = t('cs2clips.err.listen', { port: f.gsi.port, error: (err as Error).message })
      this.d.log(`cs2clips: ${this.listenError}`)
    }
  }

  // ---- kills and clips -----------------------------------------------------------------------------

  /** One post from CS2 (already checked: right token). */
  frame(f: GsiFrame): void {
    const first = this.lastSeenAt === null
    this.lastSeenAt = new Date(this.now()).toISOString()
    if (f.map !== null) this.lastMap = f.map
    const kills = this.counter.feed(f)
    if (kills > 0 && this.store.get().enabled) {
      this.d.log(`cs2clips: ${kills} kill(s)`)
      this.merger.add(kills, this.now())
      this.changed()
    } else if (first) this.changed()
  }

  private async fire(kills: number): Promise<void> {
    if (this.store.loadError) {
      this.d.reportError(t('cs2clips.err.broken', { error: this.store.loadError }))
      return
    }
    const f = this.store.get()
    if (f.onlyMulti && kills < 2) {
      this.d.log('cs2clips: one kill, not clipped (only multi-kills)')
      this.changed()
      return
    }
    this.awaiting = { id: null, path: null, until: this.now() + PATH_WAIT_MS }
    try {
      await this.d.obs.saveClip()
    } catch (err) {
      this.awaiting = null
      const message = t('cs2clips.err.saveFailed', { count: kills, error: (err as Error).message })
      this.d.log(`cs2clips: ${message}`)
      this.d.reportError(message)
      this.changed()
      return
    }
    const at = this.now()
    const early = this.awaiting?.path ?? null
    const clip: Cs2Clip = { id: `${at.toString(36)}-${randomBytes(3).toString('hex')}`, at: new Date(at).toISOString(), kills: Math.min(10, kills), map: this.lastMap, path: early }
    try {
      this.store.update((x) => ({ ...x, clips: [...x.clips, clip].slice(-CS2CLIPS_MAX_CLIPS) }))
    } catch (err) {
      this.awaiting = null
      const message = t('cs2clips.err.noteFailed', { error: (err as Error).message })
      this.d.log(`cs2clips: ${message}`)
      this.d.reportError(message)
      return
    }
    this.awaiting = early === null ? { id: clip.id, path: null, until: at + PATH_WAIT_MS } : null
    this.d.log(`cs2clips: clip of ${kills} kill(s) requested`)
    this.d.notify(t('cs2clips.toast.title', { count: kills }), t('cs2clips.toast.body', { map: clip.map ?? '-' }))
    this.changed()
  }

  /** OBS saved a clip: when a kill clip waits for its file, this is it. */
  private obsSaved(p: string): void {
    const w = this.awaiting
    if (w === null || this.now() > w.until) return
    if (w.id === null) {
      // The save request has not returned yet: the clip takes this file when it is noted.
      w.path = p
      return
    }
    this.awaiting = null
    if (this.store.loadError) {
      this.d.log(`cs2clips: the clip file ${p} could not be noted: ${this.store.loadError}`)
      return
    }
    this.store.update((x) => ({ ...x, clips: x.clips.map((c) => (c.id === w.id ? { ...c, path: p } : c)) }))
    this.changed()
  }

  // ---- safe mode: the fake GSI feed ----------------------------------------------------------------

  private fakeKills = 0

  /**
   * Safe mode: the fake feed sends what CS2 would: a post about a watched teammate (not counted) and a
   * post with `kills` new own kills. Nothing on the PC is reached.
   */
  simulate(kills: number): Cs2ClipsState {
    if (!this.d.safeMode) throw new Error(t('cs2clips.err.safeOnly'))
    if (!this.listening) throw new Error(t('cs2clips.err.notListening'))
    const self = '76561190000000001'
    const map = 'de_mirage'
    if (this.lastSeenAt === null) this.frame({ self, player: self, map, roundKills: 0, matchKills: 0 })
    this.frame({ self, player: '76561190000000002', map, roundKills: 4, matchKills: 9 })
    this.fakeKills = Math.min(this.fakeKills + kills, 999)
    this.frame({ self, player: self, map, roundKills: this.fakeKills, matchKills: this.fakeKills })
    return this.state()
  }

  /** The clips saved between two times (a recap's session). */
  between(from: string, to: string): Cs2Clip[] {
    return clipsBetween(this.store.get().clips, from, to)
  }

  /** The file of one clip (a path Vizor holds; the renderer only names the clip). */
  pathOf(id: string): string {
    const c = this.store.get().clips.find((x) => x.id === id)
    if (!c) throw new Error(t('cs2clips.err.noClip'))
    if (c.path === null) throw new Error(t('cs2clips.err.noPath'))
    return c.path
  }
}
