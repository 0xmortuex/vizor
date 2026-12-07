/**
 * cpulimit: "Keep background apps light while playing". Keeps cpulimit.json (the switch, the list, whether
 * caps are on now, a short log) and runs the session:
 *
 *  - First game start (switch on, list not empty): writes `active`, starts the guard (guard.ts), then caps
 *    every listed program's processes and their children (planCaps). Without a running guard nothing is
 *    capped. Every few seconds it looks again: new processes of a listed program are added, processes
 *    that exited are forgotten, and when a game process turns up inside one of Vizor's jobs (a capped
 *    program started it), that program's cap is turned off at once and the reason is shown.
 *  - Processes Vizor can not open (they run as administrator or as another user) go through the admin
 *    helper when it is connected; otherwise they are reported per program: never skipped in silence.
 *  - Last game closes, switch turned off, Vizor quits: caps off, jobs closed, guard stopped, `active` cleared.
 *  - Start-up with `active` still written: Vizor stopped while caps were on. The guard's log says whether
 *    it turned them off; the card says so either way.
 *
 * All work runs through one queue.
 */
import {
  appendCpuLimitLog,
  CPULIMIT_FILE_VERSION,
  CPULIMIT_POLL_MS,
  cpuLimitFileSchema,
  cpuLimitSettingsPatchSchema,
  createDefaultCpuLimitFile,
  defaultApps,
  duplicateApp,
  planCaps,
  refusalByName,
  type AppCapStatus,
  type AppRefusal,
  type CapFailure,
  type CpuLimitEvent,
  type CpuLimitFile,
  type CpuLimitSettingsPatch,
  type CpuLimitSnapshot,
  type PlanProcess
} from '../../shared/cpulimit'
import type { NeverTouchEntry } from '../../shared/never-touch'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { ERROR_ACCESS_DENIED, ERROR_INVALID_PARAMETER } from './native'
import type { JobPool, PoolAssign } from './jobs'
import type { CapGuard } from './guard'
import { t } from '../i18n'

export const CPULIMIT_SPEC: VersionedFileSpec<CpuLimitFile> = {
  label: 'cpulimit.json',
  version: CPULIMIT_FILE_VERSION,
  schema: cpuLimitFileSchema,
  migrations: {},
  createDefault: createDefaultCpuLimitFile
}

/** Processes the app can not open, capped by the elevated admin helper (its own jobs). */
export interface HelperCapRoute {
  /** True when the helper is connected now (it is never started just for this). */
  available(): boolean
  assign(exe: string, percent: number, pid: number): Promise<PoolAssign>
  /** Turn off the helper's caps of one program, or of all (null). Returns what failed. */
  release(exe: string | null): Promise<string[]>
}

export interface CpuLimitDeps {
  filePath: string
  safeMode: boolean
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the pool's job type is the backend's business
  pool: JobPool<any>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  guard: CapGuard<any>
  helper: HelperCapRoute | null
  processes: () => PlanProcess[]
  createdAt: (pid: number) => number | null
  libraryExes: () => string[]
  neverTouch: () => readonly NeverTouchEntry[]
  ownPids: () => ReadonlySet<number>
  /** The guard's log (cpulimit-guard.log), null when there is none. */
  readGuardLog: () => string | null
  now: () => Date
  log: (line: string) => void
  /** A problem the person should see now (a toast); the card shows it per program too. */
  report: (message: string) => void
  changed?: () => void
  /** 0 = no timer (tests call tick()). */
  pollMs?: number
}

export interface GameRef {
  id: string
  name: string
  exe: string
}

type Route = 'app' | 'own-job' | 'helper'

interface AppState {
  exe: string
  percent: number
  capped: Map<number, Route>
  failures: Map<number, { reason: CapFailure; code: number; detail?: string }>
  refused: AppRefusal | null
  released: 'game-joined' | null
  reported: Set<string>
}

interface Session {
  gameName: string
  apps: Map<string, AppState>
  helperUsed: boolean
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** A failed assign in plain categories. Null = the process is gone (not a failure). */
export function failureOf(r: Extract<PoolAssign, { ok: false }>): { reason: CapFailure; code: number } | null {
  if (r.step === 'open' && r.code === ERROR_INVALID_PARAMETER) return null
  if (r.step === 'open' && r.code === ERROR_ACCESS_DENIED) return { reason: 'needs-admin', code: r.code }
  if (r.step === 'assign' && r.code === ERROR_ACCESS_DENIED) return { reason: 'other-job', code: r.code }
  return { reason: 'error', code: r.code }
}

export class CpuLimitService {
  private readonly store: VersionedStore<CpuLimitFile>
  private chain: Promise<unknown> = Promise.resolve()
  private readonly running = new Map<string, GameRef>()
  private session: Session | null = null
  private timer: NodeJS.Timeout | null = null
  private stoppedNote: string | null = null

  constructor(private readonly d: CpuLimitDeps) {
    this.store = VersionedStore.open(d.filePath, CPULIMIT_SPEC)
    d.guard.onLost((why) => {
      void this.queue(() => this.guardLost(why))
    })
  }

  get loadError(): string | null {
    return this.store.loadError
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private addLog(event: CpuLimitEvent, app: string | null, detail: string | null): void {
    this.store.update((f) => ({ ...f, log: appendCpuLimitLog(f.log, { at: this.d.now().toISOString(), event, app, detail: detail === null ? null : detail.slice(0, 600) }) }))
  }

  // ---- reading ----------------------------------------------------------------------------------------

  snapshot(): CpuLimitSnapshot {
    const f = this.store.get()
    const s = this.session
    const apps: AppCapStatus[] = s ? f.settings.apps.map((a) => this.statusOf(s.apps.get(a.exe.toLowerCase()) ?? null, a.exe, a.percent)) : []
    return {
      settings: f.settings,
      active: s !== null,
      gameName: s?.gameName ?? null,
      apps,
      stoppedNote: this.stoppedNote,
      log: [...f.log].reverse(),
      loadError: this.store.loadError,
      safeMode: this.d.safeMode
    }
  }

  private statusOf(st: AppState | null, exe: string, percent: number): AppCapStatus {
    if (!st) return { exe, percent, state: 'not-running', capped: 0, ownJobs: 0, viaHelper: 0, failures: [], refused: null, released: null }
    const routes = [...st.capped.values()]
    const byReason = new Map<CapFailure, { count: number; code: number }>()
    for (const f of st.failures.values()) {
      const cur = byReason.get(f.reason)
      byReason.set(f.reason, { count: (cur?.count ?? 0) + 1, code: f.code })
    }
    const failures = [...byReason].map(([reason, v]) => ({ reason, count: v.count, code: v.code }))
    const capped = routes.length
    const state: AppCapStatus['state'] = st.refused
      ? 'refused'
      : st.released
        ? 'released'
        : capped > 0 && failures.length > 0
          ? 'partly'
          : capped > 0
            ? 'capped'
            : failures.length > 0
              ? 'failed'
              : 'not-running'
    return { exe, percent: st.percent, state, capped, ownJobs: routes.filter((r) => r === 'own-job').length, viaHelper: routes.filter((r) => r === 'helper').length, failures, refused: st.refused, released: st.released }
  }

  // ---- the switch and the list ------------------------------------------------------------------------

  /**
   * Save. Turning it on with an empty list fills in the browsers. Protected programs, games and never-touch
   * programs are refused with a plain reason. While a game runs: off = caps off now; a program removed or
   * given another cap is released (and capped again at the new value on the next pass).
   */
  setSettings(patch: CpuLimitSettingsPatch): Promise<CpuLimitSnapshot> {
    return this.queue(async () => {
      const p = cpuLimitSettingsPatchSchema.parse(patch)
      if (this.store.loadError) throw new Error(t('cpulimit.err.broken', { error: this.store.loadError }))
      if (p.apps) {
        const dup = duplicateApp(p.apps)
        if (dup) throw new Error(t('cpulimit.err.duplicate', { exe: dup }))
        for (const a of p.apps) {
          const why = refusalByName(a.exe, this.d.libraryExes(), this.d.neverTouch())
          if (why) throw new Error(t(`cpulimit.refuse.${why}`, { exe: a.exe }))
        }
      }
      const before = this.store.get().settings
      let apps = p.apps ?? before.apps
      if (p.enabled === true && !before.enabled && apps.length === 0 && p.apps === undefined) apps = defaultApps()
      const next = { ...before, ...(p.enabled !== undefined ? { enabled: p.enabled } : {}), apps }
      this.store.update((f) => ({ ...f, settings: next }))
      this.d.log(`cpulimit: settings ${JSON.stringify(next)}`)
      if (this.session) {
        if (!next.enabled || next.apps.length === 0) {
          for (const problem of await this.endSession()) this.d.report(problem)
        } else {
          const want = new Map(next.apps.map((a) => [a.exe.toLowerCase(), a.percent]))
          for (const [key, st] of [...this.session.apps]) {
            if (want.get(key) !== st.percent) await this.releaseApp(key, 'forget')
          }
          await this.tick()
        }
      } else if (next.enabled && this.running.size > 0) {
        await this.startSession([...this.running.values()][0] as GameRef)
      }
      this.d.changed?.()
      return this.snapshot()
    })
  }

  resetBroken(): CpuLimitSnapshot {
    this.store.resetBroken()
    this.d.changed?.()
    return this.snapshot()
  }

  // ---- game start and exit ----------------------------------------------------------------------------

  /** A game runs. Raises (in plain words) when the caps could not be set up; the caller reports it. */
  gameStarted(game: GameRef): Promise<void> {
    this.running.set(game.id, game)
    return this.queue(async () => {
      if (!this.running.has(game.id)) return // it closed while waiting in the queue
      if (this.session) {
        await this.tick() // the new game's processes are excluded from now on
        return
      }
      await this.startSession(game)
    })
  }

  /** A game closed: when it was the last one, caps off. Returns what could not be turned off. */
  gameExited(game: GameRef): Promise<string[]> {
    this.running.delete(game.id)
    return this.queue(async () => (this.running.size > 0 || !this.session ? [] : this.endSession()))
  }

  /** Vizor quits. */
  shutdown(): Promise<string[]> {
    this.running.clear()
    return this.queue(async () => (this.session ? this.endSession() : []))
  }

  /**
   * Start-up: `active` still written means Vizor stopped while caps were on. The guard's log line says whether
   * it turned them off. Returns a sentence to show when that is not certain.
   */
  recoverOnStartup(): Promise<string[]> {
    return this.queue(async () => {
      if (this.store.loadError) return []
      const a = this.store.get().active
      if (!a) return []
      let lifted: boolean | null = null
      try {
        const text = this.d.readGuardLog()
        if (text !== null && a.guardPid !== null) {
          const line = text
            .split(/\r?\n/)
            .reverse()
            .find((l) => l.includes(` guard ${a.guardPid}: `))
          const m = line ? / lifted (\d+) failed (\d+)/.exec(line) : null
          if (m) lifted = m[2] === '0'
        }
      } catch (err) {
        this.d.log(`cpulimit: reading the guard log failed: ${msg(err)}`)
      }
      this.stoppedNote = lifted === true ? t('cpulimit.stopped.lifted', { game: a.gameName }) : t('cpulimit.stopped.unknown', { game: a.gameName })
      this.store.update((f) => ({ ...f, active: null }))
      this.addLog('stopped-while-on', null, this.stoppedNote)
      this.d.log(`cpulimit: the last run stopped while caps were on (guard ${a.guardPid ?? '?'}: ${lifted === true ? 'lifted' : 'not confirmed'})`)
      this.d.changed?.()
      return lifted === true ? [] : [this.stoppedNote]
    })
  }

  // ---- the session ------------------------------------------------------------------------------------

  private async startSession(game: GameRef): Promise<void> {
    const f = this.store.get()
    if (!f.settings.enabled || f.settings.apps.length === 0) return
    if (this.store.loadError) throw new Error(t('cpulimit.err.broken', { error: this.store.loadError }))
    // Written first: a crash from here on is noticed at the next start.
    this.store.update((x) => ({ ...x, active: { startedAt: this.d.now().toISOString(), gameName: game.name.slice(0, 120), guardPid: null } }))
    try {
      await this.d.guard.start()
    } catch (err) {
      this.store.update((x) => ({ ...x, active: null }))
      this.addLog('failed', null, msg(err))
      this.d.log(`cpulimit: guard did not start, nothing capped: ${msg(err)}`)
      this.d.changed?.()
      throw new Error(t('cpulimit.err.guard', { error: msg(err) }), { cause: err })
    }
    this.store.update((x) => ({ ...x, active: x.active ? { ...x.active, guardPid: this.d.guard.pid() } : null }))
    this.session = { gameName: game.name.slice(0, 120), apps: new Map(), helperUsed: false }
    const pollMs = this.d.pollMs ?? CPULIMIT_POLL_MS
    if (pollMs > 0) {
      this.timer = setInterval(() => {
        this.queue(() => this.tick()).catch((err: unknown) => this.d.log(`cpulimit: pass failed: ${msg(err)}`))
      }, pollMs)
      this.timer.unref?.()
    }
    await this.tick()
  }

  /** One pass: cap new processes, forget gone ones, check that no game process sits in a Vizor job. */
  tick(): Promise<void> {
    return this.session ? this.pass() : Promise.resolve()
  }

  private async pass(): Promise<void> {
    const s = this.session
    if (!s) return
    const settings = this.store.get().settings
    const processes = this.d.processes()
    const alive = new Set(processes.map((p) => p.pid))
    const plan = planCaps(settings.apps, processes, {
      runningGameExes: [...this.running.values()].map((g) => g.exe),
      libraryExes: this.d.libraryExes(),
      neverTouch: this.d.neverTouch(),
      ownPids: this.d.ownPids(),
      createdAt: this.d.createdAt
    })
    let changed = false
    for (const ap of plan.apps) {
      const key = ap.exe.toLowerCase()
      let st = s.apps.get(key)
      if (!st) {
        st = { exe: ap.exe, percent: ap.percent, capped: new Map(), failures: new Map(), refused: null, released: null, reported: new Set() }
        s.apps.set(key, st)
      }
      if (ap.refused) {
        if (st.refused !== ap.refused) {
          if (st.capped.size > 0) await this.releaseApp(key, 'keep')
          st.refused = ap.refused
          const text = t(`cpulimit.refuse.${ap.refused}`, { exe: ap.exe })
          this.addLog('refused', ap.exe, text)
          if (ap.running) this.reportOnce(st, `refused:${ap.refused}`, text)
          changed = true
        }
        continue
      }
      st.refused = null
      if (st.released) continue
      for (const [pid, route] of [...st.capped]) {
        if (alive.has(pid)) continue
        st.capped.delete(pid)
        if (route === 'own-job') await this.d.pool.forget(ap.exe, pid)
        changed = true
      }
      for (const pid of [...st.failures.keys()]) if (!alive.has(pid)) st.failures.delete(pid)
      let added = 0
      for (const pid of ap.pids) {
        if (st.capped.has(pid) || st.failures.has(pid)) continue
        const outcome = await this.capOne(s, ap.exe, ap.percent, pid)
        if (outcome === null) continue
        changed = true
        if ('route' in outcome) {
          st.capped.set(pid, outcome.route)
          added++
        } else {
          st.failures.set(pid, outcome)
          const text = this.failureText(ap.exe, outcome.reason, outcome.code, outcome.detail)
          this.addLog('failed', ap.exe, text)
          this.d.log(`cpulimit: ${ap.exe} PID ${pid}: ${text}`)
          this.reportOnce(st, `fail:${outcome.reason}`, text)
        }
      }
      if (added > 0) {
        this.addLog('capped', ap.exe, t('cpulimit.log.capped', { count: added, percent: ap.percent }))
        this.d.log(`cpulimit: ${ap.exe}: ${added} more process(es) capped at ${ap.percent}%`)
      }
    }
    // A game process inside a Vizor job (a capped program started it): that program's cap comes off now.
    for (const [key, st] of s.apps) {
      if (st.capped.size === 0 || st.released) continue
      const joined = plan.gamePids.find((pid) => this.d.pool.contains(st.exe, pid))
      if (joined === undefined) continue
      await this.releaseApp(key, 'keep')
      st.released = 'game-joined'
      const text = t('cpulimit.err.gameJoined', { exe: st.exe })
      this.addLog('game-joined', st.exe, text)
      this.d.report(text)
      changed = true
    }
    if (changed) this.d.changed?.()
  }

  /** Cap one process: here, or through the helper when Vizor can not open it. Null = the process is gone. */
  private async capOne(s: Session, exe: string, percent: number, pid: number): Promise<{ route: Route } | { reason: CapFailure; code: number; detail?: string } | null> {
    let r: PoolAssign
    try {
      r = await this.d.pool.assign(exe, percent, pid)
    } catch (err) {
      // The job could not be made or the guard did not take it: nothing of this program is capped by it.
      return { reason: 'error', code: 0, detail: msg(err) }
    }
    if (r.ok) return { route: r.route }
    const f = failureOf(r)
    if (f === null) return null
    if (f.reason !== 'needs-admin' || !this.d.helper?.available()) return f
    try {
      const h = await this.d.helper.assign(exe, percent, pid)
      s.helperUsed = true
      if (h.ok) return { route: 'helper' }
      const hf = failureOf(h)
      return hf === null ? null : hf.reason === 'needs-admin' ? { reason: 'error', code: hf.code } : hf
    } catch (err) {
      return { reason: 'error', code: 0, detail: t('cpulimit.fail.helperError', { error: msg(err) }) }
    }
  }

  private failureText(exe: string, reason: CapFailure, code: number, detail?: string): string {
    if (detail !== undefined) return t('cpulimit.fail.setup', { exe, error: detail })
    if (reason === 'needs-admin') return t(this.d.helper?.available() ? 'cpulimit.fail.needsAdminHelper' : 'cpulimit.fail.needsAdmin', { exe })
    if (reason === 'other-job') return t('cpulimit.fail.otherJob', { exe })
    return t('cpulimit.fail.error', { exe, code })
  }

  private reportOnce(st: AppState, key: string, text: string): void {
    if (st.reported.has(key)) return
    st.reported.add(key)
    this.d.report(text)
  }

  /** Caps of one program off (here and in the helper). 'keep' keeps its state (refused or released for the rest of the session). */
  private async releaseApp(key: string, mode: 'keep' | 'forget'): Promise<string[]> {
    const s = this.session
    const st = s?.apps.get(key)
    const problems = await this.d.pool.release(key)
    if (s?.helperUsed && this.d.helper && st && [...st.capped.values()].includes('helper')) {
      try {
        problems.push(...(await this.d.helper.release(st.exe)))
      } catch (err) {
        problems.push(`${st.exe}: ${msg(err)}`)
      }
    }
    if (st) {
      st.capped.clear()
      st.failures.clear()
      if (mode === 'forget') s?.apps.delete(key)
    }
    for (const p of problems) {
      this.addLog('lift-failed', st?.exe ?? key, p)
      this.d.log(`cpulimit: turning the cap off failed: ${p}`)
    }
    return problems
  }

  /** Everything off, guard stopped. Returns sentences for what could not be turned off. */
  private async endSession(): Promise<string[]> {
    const s = this.session
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (!s) return []
    const problems = await this.d.pool.releaseAll()
    if (s.helperUsed && this.d.helper) {
      try {
        problems.push(...(await this.d.helper.release(null)))
      } catch (err) {
        problems.push(msg(err))
      }
    }
    this.session = null
    try {
      await this.d.guard.stop()
    } catch (err) {
      this.d.log(`cpulimit: stopping the guard: ${msg(err)}`)
    }
    this.store.update((f) => ({ ...f, active: null }))
    if (problems.length === 0) this.addLog('lifted', null, null)
    for (const p of problems) this.addLog('lift-failed', null, p)
    this.d.log(`cpulimit: caps off${problems.length > 0 ? `, with problems: ${problems.join('; ')}` : ''}`)
    this.d.changed?.()
    return problems.map((p) => t('cpulimit.err.lift', { error: p }))
  }

  /** The guard went away mid-session: the caps are no longer covered, so they come off now. */
  private async guardLost(why: string): Promise<void> {
    if (!this.session) return
    const problems = await this.endSession()
    const text = t('cpulimit.err.guardLost', { error: why })
    this.addLog('guard-lost', null, why)
    this.d.report(text)
    for (const p of problems) this.d.report(p)
  }
}
