/**
 * limiter: the loudness spike limiter and the max volume cap. Everything system-facing is behind
 * `LimiterBackend`, so the tests drive all of this with the in-memory one. See shared/limiter.ts for the rules.
 *
 * Per app session it keeps the person's own level ("base") and the gain it applies now (≤ 0 dB):
 *  - While not turned down, base follows whatever the session has (the person's own level).
 *  - Before the first reduction the base is written to limiter.json; while turned down, the session gets
 *    base × gain.
 *  - A volume the limiter did not write (the person, a game, Windows) is taken as the new base and the
 *    reduction is dropped for a moment: their change wins.
 *  - Vizor's own app volume rules and game profiles go through `wrapMixer`: their reads see the base and
 *    their writes become the new base, so neither side undoes the other.
 * Turning it off, quitting, or the next start after a crash puts every held session back to its base.
 */
import { VersionedStore } from '../versioned-store'
import { t } from '../i18n'
import type { MixerBackend, MixerSetRequest } from '../mixer/backend'
import type { LimiterBackend, LimiterReading } from './backend'
import { isProtectedExe, type MixerSession } from '../../shared/mixer'
import {
  appIsLimited,
  createDefaultLimiterFile,
  fromDb,
  levelAtBaseDb,
  LIMITER_EXTERNAL_HOLDOFF_MS,
  LIMITER_FILE,
  LIMITER_FILE_VERSION,
  LIMITER_HOLD_MS,
  LIMITER_MAX_HELD,
  LIMITER_POLL_MS,
  LIMITER_VOLUME_EPS,
  LIMITER_WRITE_STEP,
  limiterFileSchema,
  limiterSettingsSchema,
  percent,
  SILENT_DB,
  stepEnvelope,
  type LimiterAppNow,
  type LimiterFile,
  type LimiterHeld,
  type LimiterSettings,
  type LimiterSettingsPatch,
  type LimiterSnapshot
} from '../../shared/limiter'

export interface LimiterTimers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface LimiterServiceDeps {
  filePath: string
  backend: LimiterBackend
  /** Vizor's own program file name: its sounds are never limited. */
  ownExe: string | null
  safeMode: boolean
  now?: () => number
  /** Set to drive `tick()` by hand (the tests): no timer is started. */
  manual?: boolean
  timers?: LimiterTimers
  log?: (line: string) => void
  reportError?: (message: string) => void
}

interface SessionState {
  exe: string
  name: string
  base: number
  gainDb: number
  lastOverAt: number | null
  /** What the limiter last wrote (null = it is not holding the session below base). */
  written: number | null
  holdoffUntil: number
  peakDb: number | null
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const near = (a: number, b: number, eps = LIMITER_VOLUME_EPS): boolean => Math.abs(a - b) <= eps

export const limiterFileSpec = {
  label: LIMITER_FILE,
  version: LIMITER_FILE_VERSION,
  schema: limiterFileSchema,
  migrations: {},
  createDefault: createDefaultLimiterFile
}

export class LimiterService {
  private readonly store: VersionedStore<LimiterFile>
  private readonly states = new Map<string, SessionState>()
  /** exe -> the record of a session that closed while it was turned down (Windows keeps that volume for the next one). */
  private readonly closedLow = new Map<string, LimiterHeld>()
  private chain: Promise<unknown> = Promise.resolve()
  private timer: unknown = null
  private lastTickAt: number | null = null
  private problem: string | null = null
  private lastReported = ''
  private master: number | null = null
  private stopped = false
  private note: string | null = null

  constructor(private readonly d: LimiterServiceDeps) {
    this.store = VersionedStore.open(d.filePath, limiterFileSpec)
  }

  private now(): number {
    return this.d.now?.() ?? Date.now()
  }

  get settings(): LimiterSettings {
    return this.store.get().settings
  }

  private get active(): boolean {
    const s = this.settings
    return !this.stopped && this.store.loadError === null && (s.enabled || s.capEnabled)
  }

  // ---- reading -----------------------------------------------------------------------------------------------

  snapshot(): LimiterSnapshot {
    const s = this.settings
    const apps: LimiterAppNow[] = []
    const byExe = new Map<string, LimiterAppNow>()
    for (const st of this.states.values()) {
      if (st.exe === '' || isProtectedExe(st.exe, this.d.ownExe, t).protected) continue
      const prev = byExe.get(st.exe)
      const row: LimiterAppNow = {
        exe: st.exe,
        name: st.name !== '' ? st.name : st.exe,
        basePercent: percent(st.base),
        reductionDb: Math.round(-st.gainDb * 10) / 10 || 0,
        peakDb: st.peakDb === null ? null : Math.round(st.peakDb * 10) / 10,
        limited: s.enabled && appIsLimited(st.exe, s)
      }
      if (!prev) {
        byExe.set(st.exe, row)
        apps.push(row)
      } else {
        prev.reductionDb = Math.max(prev.reductionDb, row.reductionDb)
        prev.peakDb = prev.peakDb === null ? row.peakDb : row.peakDb === null ? prev.peakDb : Math.max(prev.peakDb, row.peakDb)
        prev.basePercent = Math.max(prev.basePercent, row.basePercent)
      }
    }
    apps.sort((a, b) => b.reductionDb - a.reductionDb || a.name.localeCompare(b.name))
    const cap = this.store.get().capHeld
    return {
      settings: s,
      running: this.timer !== null || (this.d.manual === true && this.active),
      problem: this.problem,
      loadError: this.store.loadError,
      safeMode: this.d.safeMode,
      apps,
      cap: cap ? { userPercent: percent(cap.userLevel), capPercent: percent(cap.capLevel) } : null,
      masterPercent: this.master === null ? null : percent(this.master),
      note: this.note
    }
  }

  /** The person's own level of a session the limiter holds below it, or null (then the session's own volume is theirs). */
  baseOf(id: string): number | null {
    const st = this.states.get(id)
    return st && st.written !== null ? st.base : null
  }

  // ---- settings ----------------------------------------------------------------------------------------------

  setSettings(patch: LimiterSettingsPatch): Promise<LimiterSnapshot> {
    return this.enqueue(async () => {
      const before = this.settings
      const next = limiterSettingsSchema.parse({ ...before, ...patch })
      this.store.update((f) => ({ ...f, settings: next }))
      const problems: string[] = []
      if (!next.enabled && before.enabled) problems.push(...(await this.releaseAll()))
      else if (next.enabled) {
        // An app that is no longer chosen is put back now.
        for (const [id, st] of [...this.states]) if (st.written !== null && !appIsLimited(st.exe, next)) problems.push(...(await this.putBack(id)))
      }
      if (!next.capEnabled && before.capEnabled) problems.push(...(await this.releaseCap()))
      else if (next.capEnabled && before.capEnabled && next.capPercent !== before.capPercent) problems.push(...(await this.recap(next.capPercent / 100)))
      this.schedule()
      if (problems.length > 0) throw new Error(t('limiter.err.restore', { problems: problems.join('; ') }))
      return this.snapshot()
    })
  }

  async resetBroken(): Promise<LimiterSnapshot> {
    this.store.resetBroken()
    try {
      // The file may have been fine and hold volumes a crashed run left turned down.
      await this.recoverOnStartup()
    } finally {
      this.schedule()
    }
    return this.snapshot()
  }

  // ---- the mixer, game rules and profiles -----------------------------------------------------------------------

  /**
   * The mixer's backend as the rest of Vizor sees it while the limiter runs: a session the limiter holds below
   * the person's level reads as that level, and a volume set on it becomes the new level (the limiter keeps
   * turning it down from there while it is loud, then comes back to exactly that level).
   */
  wrapMixer(inner: MixerBackend): MixerBackend {
    return {
      check: () => inner.check(),
      list: async (): Promise<MixerSession[]> => (await inner.list()).map((s) => {
        const base = this.baseOf(s.id)
        return base === null ? s : { ...s, volume: base }
      }),
      set: async (id: string, req: MixerSetRequest): Promise<boolean> => {
        if (req.volume !== undefined && this.baseOf(id) !== null) {
          const found = await this.rebase(id, req.volume)
          if (!found) return false
          if (req.muted === undefined) return true
          return inner.set(id, { muted: req.muted })
        }
        return inner.set(id, req)
      }
    }
  }

  /** A new base for a held session, from Vizor's own mixer: kept, written down, and applied at the current gain. */
  rebase(id: string, base: number): Promise<boolean> {
    return this.enqueue(async () => {
      const st = this.states.get(id)
      if (!st || st.written === null) return this.d.backend.setSession(id, base)
      st.base = base
      this.hold(id, st)
      const v = base * fromDb(st.gainDb)
      const found = await this.d.backend.setSession(id, v)
      if (!found) {
        this.forget(id)
        return false
      }
      st.written = v
      return true
    })
  }

  // ---- start, stop -------------------------------------------------------------------------------------------------

  /**
   * At start: sessions a crashed run left turned down get their level back, and a master volume the cap
   * lowered too. A level someone changed since (outside the range the limiter could have written) is left.
   * Returns a sentence for the owner, or null when nothing was left.
   */
  recoverOnStartup(): Promise<string | null> {
    return this.enqueue(async () => {
      const f = this.store.get()
      if (this.store.loadError || (f.held.length === 0 && f.capHeld === null)) return null
      const reading = await this.d.backend.poll()
      let restored = 0
      const problems: string[] = []
      for (const h of f.held) {
        const own = reading.sessions.filter((x) => x.id === h.id)
        // A program that was closed and opened again has a new session, at the volume Windows kept for it.
        const targets = own.length > 0 ? own : reading.sessions.filter((x) => h.exe !== '' && x.exe === h.exe && !f.held.some((o) => o.id === x.id))
        for (const s of targets) {
          if (s.volume < h.floor - LIMITER_VOLUME_EPS || s.volume > h.base + LIMITER_VOLUME_EPS) continue
          if (near(s.volume, h.base)) continue
          try {
            if (await this.d.backend.setSession(s.id, h.base)) restored++
          } catch (err) {
            problems.push(`${h.name !== '' ? h.name : h.exe}: ${msg(err)}`)
          }
        }
      }
      let master = false
      const cap = f.capHeld
      if (cap) {
        const ep = reading.endpoint
        const same = ep !== null && ep.id === cap.deviceId
        if (!same || near(ep.volume, cap.capLevel)) {
          try {
            master = await this.d.backend.setEndpoint(cap.deviceId, cap.userLevel)
          } catch (err) {
            problems.push(t('limiter.err.master', { error: msg(err) }))
          }
        }
      }
      if (problems.length > 0) throw new Error(t('limiter.err.recover', { problems: problems.join('; ') }))
      this.store.update((x) => ({ ...x, held: [], capHeld: null }))
      if (restored === 0 && !master) return null
      this.note = master ? t('limiter.recoveredMaster', { count: restored }) : t('limiter.recovered', { count: restored })
      return this.note
    })
  }

  /** Start reading levels if the limiter or the cap is on (call once, after recoverOnStartup). */
  start(): void {
    this.schedule()
  }

  /** Vizor is closing: every app and the master volume back to the person's level, the reader ended. */
  shutdown(): Promise<string[]> {
    return this.enqueue(async () => {
      this.stopped = true
      this.stopTimer()
      const problems = [...(await this.releaseAll()), ...(await this.releaseCap())]
      try {
        await this.d.backend.close()
      } catch (err) {
        problems.push(msg(err))
      }
      return problems
    })
  }

  // ---- the loop ------------------------------------------------------------------------------------------------------

  private schedule(): void {
    if (this.d.manual) return
    if (!this.active) {
      this.stopTimer()
      this.states.clear()
      this.lastTickAt = null
      void this.d.backend.close().catch((err: unknown) => this.d.log?.(`limiter: reader did not close: ${msg(err)}`))
      return
    }
    if (this.timer !== null) return
    const timers = this.timerApi()
    // The time a reading takes counts toward the next one, so the readings stay about 50 ms apart.
    const loop = (delay: number): void => {
      this.timer = timers.setTimeout(() => {
        const started = Date.now()
        void this.tick().finally(() => {
          if (this.timer !== null) loop(this.problem === null ? Math.max(5, LIMITER_POLL_MS - (Date.now() - started)) : 2000)
        })
      }, delay)
      ;(this.timer as { unref?: () => void } | null)?.unref?.()
    }
    loop(LIMITER_POLL_MS)
  }

  private stopTimer(): void {
    if (this.timer === null) return
    this.timerApi().clearTimeout(this.timer)
    this.timer = null
  }

  private timerApi(): LimiterTimers {
    return this.d.timers ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }
  }

  /** One reading and its changes. Public so the tests can drive it without a timer. Never raises: a problem is reported once and shown. */
  async tick(): Promise<void> {
    if (!this.active) return
    try {
      await this.enqueue(async () => {
        if (!this.active) return
        const reading = await this.d.backend.poll()
        const now = this.now()
        const dt = this.lastTickAt === null ? LIMITER_POLL_MS : now - this.lastTickAt
        this.lastTickAt = now
        const problems: string[] = []
        await this.limitSessions(reading, now, dt, problems)
        if (this.settings.capEnabled) await this.capMaster(reading, problems)
        else this.master = reading.endpoint?.volume ?? null
        if (problems.length > 0) throw new Error(problems.join('; '))
      })
      this.problem = null
      this.lastReported = ''
    } catch (err) {
      const m = t('limiter.err.tick', { error: msg(err) })
      this.problem = m
      if (m !== this.lastReported) {
        this.lastReported = m
        this.d.log?.(`limiter: ${m}`)
        this.d.reportError?.(m)
      }
    }
  }

  private async limitSessions(reading: LimiterReading, now: number, dt: number, problems: string[]): Promise<void> {
    const s = this.settings
    const seen = new Set(reading.sessions.map((r) => r.id))
    for (const id of [...this.states.keys()]) if (!seen.has(id)) this.forget(id)
    for (const r of reading.sessions) {
      let st = this.states.get(r.id)
      if (!st) {
        st = { exe: r.exe, name: r.name, base: r.volume, gainDb: 0, lastOverAt: null, written: null, holdoffUntil: 0, peakDb: null }
        this.states.set(r.id, st)
        const low = r.exe === '' ? undefined : this.closedLow.get(r.exe)
        if (low) {
          this.closedLow.delete(r.exe)
          if (r.volume > 0 && r.volume >= low.floor - LIMITER_VOLUME_EPS && r.volume < low.base && !near(r.volume, low.base)) {
            // Opened again at the turned-down level: the person's level is the one from before.
            const opened = { ...st, base: low.base, gainDb: 20 * Math.log10(r.volume / low.base), written: r.volume }
            if (this.hold(r.id, opened)) Object.assign(st, opened)
          }
        }
      }
      st.exe = r.exe
      st.name = r.name
      const limited = s.enabled && appIsLimited(r.exe, s) && !isProtectedExe(r.exe, this.d.ownExe, t).protected
      if (st.written !== null && !near(r.volume, st.written)) {
        // Someone else set this volume while it was turned down: that is the person's level now.
        st.base = r.volume
        st.gainDb = 0
        st.written = null
        st.lastOverAt = null
        st.holdoffUntil = now + LIMITER_EXTERNAL_HOLDOFF_MS
        this.hold(r.id, st)
        this.d.log?.(`limiter: ${r.exe || r.id} was changed to ${percent(r.volume)}% outside the limiter; that is the new level`)
      } else if (st.written === null && !near(r.volume, st.base, 0)) {
        st.base = r.volume
        if (this.isHeld(r.id)) this.hold(r.id, st)
      }
      const level = levelAtBaseDb(r.muted ? 0 : r.peak, st.gainDb)
      st.peakDb = level <= SILENT_DB ? null : level
      if (!limited) {
        if (st.written !== null) problems.push(...(await this.putBack(r.id)))
        continue
      }
      if (st.base <= LIMITER_VOLUME_EPS) continue
      const next = now < st.holdoffUntil ? { gainDb: 0, lastOverAt: st.lastOverAt } : stepEnvelope({ gainDb: st.gainDb, lastOverAt: st.lastOverAt }, level, now, dt, { thresholdDb: s.thresholdDb, reductionDb: s.reductionDb, releaseMs: s.releaseMs, holdMs: LIMITER_HOLD_MS })
      st.lastOverAt = next.lastOverAt
      if (next.gainDb === st.gainDb && (st.written !== null || next.gainDb === 0)) continue
      const target = next.gainDb >= 0 ? st.base : st.base * fromDb(next.gainDb)
      const current = st.written ?? r.volume
      if (next.gainDb < 0 && Math.abs(target - current) < LIMITER_WRITE_STEP) {
        // Too small a step to write; the gain still moves so the next step is measured from it.
        if (st.written !== null) st.gainDb = next.gainDb
        continue
      }
      try {
        if (st.written === null) {
          if (!this.hold(r.id, st)) continue
        }
        const found = await this.d.backend.setSession(r.id, target)
        if (!found) {
          this.forget(r.id)
          continue
        }
        st.gainDb = next.gainDb
        st.written = next.gainDb >= 0 ? null : target
      } catch (err) {
        problems.push(`${r.name || r.exe}: ${msg(err)}`)
      }
    }
  }

  /** The max volume cap: the master volume of the default playback device never above the cap. */
  private async capMaster(reading: LimiterReading, problems: string[]): Promise<void> {
    const ep = reading.endpoint
    this.master = ep?.volume ?? null
    const capLevel = this.settings.capPercent / 100
    const held = this.store.get().capHeld
    if (held && (ep === null || ep.id !== held.deviceId)) {
      // The default device changed: the one the cap lowered gets its level back.
      problems.push(...(await this.releaseCap()))
      if (ep === null || this.store.get().capHeld !== null) return
      return this.capMaster(reading, problems)
    }
    if (ep === null) return
    if (held) {
      if (near(ep.volume, held.capLevel)) return
      if (ep.volume < held.capLevel) {
        // The person turned it down below the cap: their level stands, nothing to give back.
        this.store.update((f) => ({ ...f, capHeld: null }))
        return
      }
    }
    if (ep.volume <= capLevel + LIMITER_VOLUME_EPS) return
    this.store.update((f) => ({ ...f, capHeld: { deviceId: ep.id, userLevel: ep.volume, capLevel, at: new Date(this.now()).toISOString() } }))
    try {
      if (await this.d.backend.setEndpoint(ep.id, capLevel)) this.master = capLevel
      else this.store.update((f) => ({ ...f, capHeld: null }))
    } catch (err) {
      problems.push(t('limiter.err.master', { error: msg(err) }))
    }
  }

  /** A new cap while it holds the master volume: lower or give back, never above the person's level. */
  private async recap(capLevel: number): Promise<string[]> {
    const held = this.store.get().capHeld
    if (!held) return []
    try {
      if (held.userLevel <= capLevel + LIMITER_VOLUME_EPS) return await this.releaseCap()
      if (!(await this.d.backend.setEndpoint(held.deviceId, capLevel))) {
        this.store.update((f) => ({ ...f, capHeld: null }))
        return []
      }
      this.store.update((f) => ({ ...f, capHeld: f.capHeld ? { ...f.capHeld, capLevel } : null }))
      return []
    } catch (err) {
      return [t('limiter.err.master', { error: msg(err) })]
    }
  }

  private async releaseCap(): Promise<string[]> {
    const held = this.store.get().capHeld
    if (!held) return []
    try {
      await this.d.backend.setEndpoint(held.deviceId, held.userLevel)
      this.store.update((f) => ({ ...f, capHeld: null }))
      return []
    } catch (err) {
      return [t('limiter.err.master', { error: msg(err) })]
    }
  }

  // ---- held sessions -----------------------------------------------------------------------------------------------

  private isHeld(id: string): boolean {
    return this.store.get().held.some((h) => h.id === id)
  }

  /** Writes the session's base down (before it is changed). False when the record is full. */
  private hold(id: string, st: SessionState): boolean {
    const floor = st.base * fromDb(-this.settings.reductionDb)
    const f = this.store.get()
    const i = f.held.findIndex((h) => h.id === id)
    if (i >= 0) {
      const h = f.held[i]
      if (h && near(h.base, st.base, 0) && near(h.floor, floor, 0)) return true
    } else if (f.held.length >= LIMITER_MAX_HELD) {
      this.d.log?.(`limiter: ${LIMITER_MAX_HELD} apps already held; ${st.exe} is not limited`)
      return false
    }
    const rec = { id, exe: st.exe, name: st.name.slice(0, 120), base: st.base, floor, at: new Date(this.now()).toISOString() }
    this.store.update((x) => ({ ...x, held: i >= 0 ? x.held.map((h) => (h.id === id ? rec : h)) : [...x.held, rec] }))
    return true
  }

  private forget(id: string): void {
    const low = this.states.get(id)?.written != null ? this.store.get().held.find((h) => h.id === id) : undefined
    if (low && low.exe !== '') this.closedLow.set(low.exe, low)
    this.states.delete(id)
    if (this.isHeld(id)) this.store.update((f) => ({ ...f, held: f.held.filter((h) => h.id !== id) }))
  }

  /** One session back to its base now. */
  private async putBack(id: string): Promise<string[]> {
    const st = this.states.get(id)
    if (!st) return []
    try {
      if (st.written !== null) await this.d.backend.setSession(id, st.base)
      st.written = null
      st.gainDb = 0
      st.lastOverAt = null
      if (this.isHeld(id)) this.store.update((f) => ({ ...f, held: f.held.filter((h) => h.id !== id) }))
      return []
    } catch (err) {
      return [`${st.name || st.exe}: ${msg(err)}`]
    }
  }

  /** Every held session back to its base (turned off, or quitting). Sessions not seen this run come from the file. */
  private async releaseAll(): Promise<string[]> {
    const problems: string[] = []
    for (const id of [...this.states.keys()]) problems.push(...(await this.putBack(id)))
    this.states.clear()
    this.lastTickAt = null
    return problems
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(() => fn())
    this.chain = run.catch(() => undefined)
    return run
  }
}

