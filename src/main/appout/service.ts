/**
 * appout: the per-app device choice. Everything system-facing is behind `AppOutBackend`, so the tests
 * drive all of this with the in-memory one.
 *
 * What it promises:
 *  - Nothing happens by itself. An app's device is changed only when the owner picks one on the page,
 *    presses "Reset all to default", or made a game's rule send that app to a device (Audio › App
 *    volumes, the mixer's rule: one rule system).
 *  - Before an app is changed, what Windows had for it (the device, or "Default") is read and written
 *    into appout.json. A game's change is put back exactly when the game exits, when Vizor quits, from
 *    History, or at the next start after a crash.
 *  - Windows needs a running process to change an app's choice. An app that was closed when its
 *    device had to be put back is put back the next time it is seen (the record says "pending").
 *  - A choice made on the page stays (it is the owner's own choice) but History can undo it.
 *  - Errors are said per app; one app failing never stops the others.
 */
import { isProtectedExe } from '../../shared/mixer'
import {
  APPOUT_FILE,
  APPOUT_FILE_VERSION,
  APPOUT_MAX_APPS_SHOWN,
  appOutFileSchema,
  choiceOf,
  choiceText,
  createDefaultAppOutFile,
  GAME_OWNER,
  MANUAL_OWNER,
  sameDevice,
  type AppOutApp,
  type AppOutChoice,
  type AppOutFile,
  type AppOutFlow,
  type AppOutHeld,
  type AppOutReadApp,
  type AppOutReading,
  type AppOutResetResult,
  type AppOutRuleDevice,
  type AppOutState
} from '../../shared/appout'
import type { ChangeRecorder } from '../restore/types'
import type { VersionedFileSpec, VersionedStore } from '../versioned-store'
import type { AppOutBackend, AppOutSetRequest } from './backend'
import { t } from '../i18n'

export const APPOUT_SPEC: VersionedFileSpec<AppOutFile> = {
  label: APPOUT_FILE,
  version: APPOUT_FILE_VERSION,
  schema: appOutFileSchema,
  migrations: {},
  createDefault: createDefaultAppOutFile
}

export interface AppOutTimers {
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
}

export interface AppOutServiceDeps {
  backend: AppOutBackend
  store: VersionedStore<AppOutFile>
  recorder?: ChangeRecorder
  /** This app's own program file name (never listed, never changed). */
  ownExe: string | null
  safeMode: boolean
  now?: () => Date
  /** How often a closed app waiting to be put back is looked for (default 30 s). */
  pendingPollMs?: number
  timers?: AppOutTimers
  log?: (line: string) => void
  reportError?: (message: string) => void
}

/** A game's rule lines that send an app to a device (from the mixer's rule). */
export interface AppOutGameEntry {
  app: string
  output: AppOutRuleDevice
}

export type AppOutRef = { kind: 'game'; id: string } | { kind: 'manual'; exe: string; flow: AppOutFlow }

interface ActiveGame {
  id: string
  name: string
  entries: AppOutGameEntry[]
}

interface Change {
  app: AppOutReadApp
  flow: AppOutFlow
  to: AppOutChoice
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const clip = (s: string, n = 380): string => (s.length <= n ? s : `${s.slice(0, n - 1)}…`)
const keyOf = (exe: string, flow: AppOutFlow): string => `${exe} ${flow}`
const flowWord = (flow: AppOutFlow): string => (flow === 'output' ? 'output' : 'input')
const currentOf = (app: AppOutReadApp, flow: AppOutFlow): string | null => (flow === 'output' ? app.output : app.input)

export class AppOutService {
  private active: ActiveGame[] = []
  /** Games whose change was undone from History while they run: not applied again until they exit. */
  private readonly suspended = new Set<string>()
  /** exe -> the last problem with that app. */
  private readonly errors = new Map<string, string>()
  /** Apps changed while they were running: many only move to the new device after a restart. */
  private readonly restartHint = new Set<string>()
  private readonly gameJournal = new Map<string, string>()
  private readonly manualJournal = new Map<string, string>()
  private chain: Promise<unknown> = Promise.resolve()
  private pendingTimer: unknown = null

  constructor(private readonly d: AppOutServiceDeps) {}

  // ---- reading --------------------------------------------------------------------------------------------

  /** What the page shows. Also puts back a closed app that was waiting and is open again. */
  state(): Promise<AppOutState> {
    return this.enqueue(async () => {
      const reading = await this.d.backend.read()
      if (reading.support.ok) await this.settlePending(reading)
      return this.stateOf(reading)
    })
  }

  private stateOf(reading: AppOutReading): AppOutState {
    const f = this.d.store.get()
    const base = {
      build: this.d.backend.build(),
      changedCount: f.held.filter((h) => h.owners.length > 0).length,
      pending: f.held.filter((h) => h.pending).map((h) => ({ exe: h.exe, name: h.name, flow: h.flow })),
      activeGames: this.active.filter((g) => !this.suspended.has(g.id)).map((g) => g.name),
      safeMode: this.d.safeMode
    }
    if (!reading.support.ok) {
      return { ...base, supported: false, problem: reading.support.reason, variant: null, outputs: [], inputs: [], apps: [] }
    }
    const apps: AppOutApp[] = reading.apps
      .filter((a) => !isProtectedExe(a.exe, this.d.ownExe, t).protected)
      .map((a) => ({
        exe: a.exe,
        name: a.name,
        playing: a.playing,
        output: a.output,
        input: a.input,
        changed: f.held.some((h) => h.exe === a.exe && h.owners.length > 0),
        restartHint: this.restartHint.has(a.exe),
        error: this.errors.get(a.exe) ?? (a.error !== null ? t('appout.err.read', { error: a.error }) : null)
      }))
      .sort((a, b) => Number(b.playing) - Number(a.playing) || a.name.localeCompare(b.name))
      .slice(0, APPOUT_MAX_APPS_SHOWN)
    return {
      ...base,
      supported: true,
      problem: this.d.store.loadError !== null ? t('appout.err.store', { error: this.d.store.loadError }) : null,
      variant: reading.support.variant,
      outputs: reading.outputs,
      inputs: reading.inputs,
      apps
    }
  }

  // ---- the page ---------------------------------------------------------------------------------------------

  /** The owner picked a device (null = Default) for one app. Raises with the app's problem when it could not be set. */
  setApp(exe: string, flow: AppOutFlow, id: string | null): Promise<AppOutState> {
    return this.enqueue(async () => {
      const key = exe.toLowerCase()
      const p = isProtectedExe(key, this.d.ownExe, t)
      if (p.protected) throw new Error(p.reason ?? t('appout.err.protected'))
      const reading = await this.readSupported()
      const app = reading.apps.find((a) => a.exe === key)
      if (!app) throw new Error(t('appout.err.notRunningNamed', { app: key }))
      const devices = flow === 'output' ? reading.outputs : reading.inputs
      if (id !== null && !devices.some((d) => sameDevice(d.id, id))) throw new Error(t('appout.err.notConnectedNamed', { app: app.name }))
      const problems = await this.changeManual(reading, [{ app, flow, to: choiceOf(id, devices) }])
      if (problems.length > 0) throw new Error(problems[0])
      return this.stateOf(await this.d.backend.read())
    })
  }

  /** "Reset all to default": every listed app that has its own device goes back to Default. */
  resetAll(): Promise<AppOutResetResult> {
    return this.enqueue(async () => {
      const reading = await this.readSupported()
      const changes: Change[] = []
      for (const app of reading.apps) {
        if (isProtectedExe(app.exe, this.d.ownExe, t).protected) continue
        if (app.output !== null) changes.push({ app, flow: 'output', to: { id: null, name: 'Default' } })
        if (app.input !== null) changes.push({ app, flow: 'input', to: { id: null, name: 'Default' } })
      }
      const problems = await this.changeManual(reading, changes)
      return { changed: changes.length - problems.length, problems, state: this.stateOf(await this.d.backend.read()) }
    })
  }

  /** appout.json could not be read: move it aside (never deleted) and start with nothing recorded. */
  resetBroken(): Promise<AppOutState> {
    return this.enqueue(async () => {
      const aside = this.d.store.resetBroken()
      this.d.log?.(`appout: the unreadable ${APPOUT_FILE} was moved to ${aside}`)
      return this.stateOf(await this.d.backend.read())
    })
  }

  /** Make choices from the page. Returns one sentence per app that failed. */
  private async changeManual(reading: AppOutReading, changes: Change[]): Promise<string[]> {
    if (changes.length === 0) return []
    if (this.d.store.loadError !== null) throw new Error(t('appout.err.store', { error: this.d.store.loadError }))
    // Journal and record first, then change.
    const journalIds = new Map<string, { id: string; created: boolean }>()
    const added: { exe: string; flow: AppOutFlow; created: boolean; hadManual: boolean; manual: AppOutChoice | null }[] = []
    for (const c of changes) {
      const devices = c.flow === 'output' ? reading.outputs : reading.inputs
      const before = choiceOf(currentOf(c.app, c.flow), devices)
      const k = keyOf(c.app.exe, c.flow)
      const target = this.manualTarget(c.app.exe, c.flow)
      let jid = this.manualJournal.get(k) ?? ''
      let created = false
      if (this.d.recorder && jid === '') {
        jid = this.d.recorder.begin({
          source: 'appout',
          what: clip(`Sent ${c.app.name} (${flowWord(c.flow)}) to ${choiceText(c.to)}`),
          target,
          before: clip(`${c.app.name}: ${choiceText(before)}`),
          after: clip(`${c.app.name}: ${choiceText(c.to)}`),
          reversible: 'yes',
          persistent: true,
          ref: { kind: 'manual', exe: c.app.exe, flow: c.flow }
        })
        created = jid !== ''
        if (created) this.manualJournal.set(k, jid)
      } else if (this.d.recorder) {
        this.d.recorder.amended('appout', target, { what: clip(`Sent ${c.app.name} (${flowWord(c.flow)}) to ${choiceText(c.to)}`), after: clip(`${c.app.name}: ${choiceText(c.to)}`) })
      }
      journalIds.set(k, { id: jid, created })
      const rec = this.held(c.app.exe, c.flow)
      added.push({ exe: c.app.exe, flow: c.flow, created: rec === undefined, hadManual: rec?.owners.includes(MANUAL_OWNER) ?? false, manual: rec?.manual ?? null })
      this.hold(c.app, c.flow, before, MANUAL_OWNER, c.to)
    }
    const results = await this.d.backend.set(changes.map((c) => this.request(c.app, c.flow, c.to.id)))
    const problems: string[] = []
    results.forEach((r, i) => {
      const c = changes[i] as Change
      const a = added[i] as (typeof added)[number]
      const k = keyOf(c.app.exe, c.flow)
      const j = journalIds.get(k) as { id: string; created: boolean }
      if (!r.ok) {
        const text = t('appout.err.couldNotSet', { app: c.app.name, error: r.error ?? '' })
        problems.push(text)
        this.errors.set(c.app.exe, text)
        // Nothing changed: the record goes back to what it was.
        if (a.created) this.drop(c.app.exe, c.flow)
        else this.update(c.app.exe, c.flow, (h) => ({ ...h, owners: a.hadManual ? h.owners : h.owners.filter((o) => o !== MANUAL_OWNER), manual: a.manual }))
        if (j.created) {
          this.d.recorder?.failed(j.id, r.error ?? 'Windows did not change it.')
          this.manualJournal.delete(k)
        }
        return
      }
      this.errors.delete(c.app.exe)
      this.restartHint.add(c.app.exe)
      if (j.created) this.d.recorder?.applied(j.id)
      // Back to what it had before Vizor (and no game holds it): nothing is changed any more.
      const h = this.held(c.app.exe, c.flow)
      if (h && h.owners.every((o) => o === MANUAL_OWNER) && sameDevice(h.original.id, c.to.id)) {
        this.drop(c.app.exe, c.flow)
        if (this.manualJournal.has(k)) this.d.recorder?.reverted('appout', this.manualTarget(c.app.exe, c.flow), { ok: true, note: 'Set back to what it had before.' })
        this.manualJournal.delete(k)
      }
    })
    return problems
  }

  // ---- games (called by the mixer, whose rule holds the devices) ----------------------------------------------

  /** A game started: send the apps of its rule to their devices. Raises when none of them could be set. */
  gameStarted(gameId: string, gameName: string, entries: readonly AppOutGameEntry[]): Promise<void> {
    return this.enqueue(async () => {
      this.active = this.active.filter((g) => g.id !== gameId)
      this.suspended.delete(gameId)
      if (entries.length === 0) return
      this.active.push({ id: gameId, name: gameName, entries: entries.map((e) => ({ app: e.app.toLowerCase(), output: e.output })) })
      if (this.d.store.loadError !== null) throw new Error(t('appout.err.store', { error: this.d.store.loadError }))
      this.d.store.update((f) => ({ ...f, games: { ...f.games, [gameId]: gameName } }))
      const reading = await this.readSupported()
      const r = await this.applyGames(reading)
      if (r.problems.length > 0 && r.applied === 0) throw new Error(t('appout.err.gameFailed', { problems: r.problems.join('; ') }))
      if (r.problems.length > 0) this.d.reportError?.(t('appout.err.gameSome', { problems: r.problems.join('; ') }))
    })
  }

  /** An app opened after the game started gets its device too, and a closed app waiting to be put back is. */
  async poll(): Promise<void> {
    const waiting = this.d.store.get().held.some((h) => h.pending)
    if (this.active.length === 0 && !waiting) return
    await this.enqueue(async () => {
      const reading = await this.d.backend.read()
      if (!reading.support.ok) return
      await this.settlePending(reading)
      const r = await this.applyGames(reading)
      if (r.problems.length > 0) this.d.reportError?.(t('appout.err.gameSome', { problems: r.problems.join('; ') }))
    })
  }

  /** The game exited: every app its rule changed goes back. Returns what could not be put back. */
  gameExited(gameId: string): Promise<string[]> {
    return this.enqueue(async () => {
      const game = this.active.find((g) => g.id === gameId)
      this.active = this.active.filter((g) => g.id !== gameId)
      this.suspended.delete(gameId)
      const owner = `${GAME_OWNER}${gameId}`
      if (!this.d.store.get().held.some((h) => h.owners.includes(owner))) {
        this.settleGameJournal(gameId, game?.name ?? gameId, [], [])
        return []
      }
      const r = await this.releaseOwner(owner)
      this.settleGameJournal(gameId, game?.name ?? this.d.store.get().games[gameId] ?? gameId, r.problems, r.waiting)
      this.forgetGame(gameId)
      return r.problems
    })
  }

  /** Vizor is closing: put back what games changed. */
  async shutdown(): Promise<string[]> {
    const problems: string[] = []
    for (const g of [...this.active].reverse()) problems.push(...(await this.gameExited(g.id)))
    this.stopPendingTimer()
    return problems
  }

  /** At start: a game's devices were still changed when Vizor ended. Put them back from the record. */
  recoverOnStartup(): Promise<string | null> {
    return this.enqueue(async () => {
      const f = this.d.store.get()
      const owners = new Set(f.held.flatMap((h) => h.owners.filter((o) => o.startsWith(GAME_OWNER))))
      const waiting = f.held.some((h) => h.pending)
      if (owners.size === 0 && !waiting) return null
      if (this.d.store.loadError !== null) throw new Error(t('appout.err.store', { error: this.d.store.loadError }))
      this.d.store.update((x) => ({ ...x, held: x.held.map((h) => ({ ...h, owners: h.owners.filter((o) => !o.startsWith(GAME_OWNER)) })) }))
      const r = await this.settleAll()
      for (const owner of owners) {
        const id = owner.slice(GAME_OWNER.length)
        this.d.recorder?.reverted('appout', this.gameTarget(f.games[id] ?? id), r.problems.length === 0 ? { ok: true, note: 'Put back at the next start.' } : { ok: false, error: r.problems.join('; ') })
        this.forgetGame(id)
      }
      if (r.problems.length > 0) throw new Error(t('appout.err.recover', { problems: r.problems.join('; ') }))
      return r.waiting.length > 0 ? t('appout.recoveredWaiting', { count: r.restored, apps: r.waiting.join(', ') }) : t('appout.recovered', { count: r.restored })
    })
  }

  // ---- History ---------------------------------------------------------------------------------------------------

  isChanged(ref: AppOutRef): boolean {
    const f = this.d.store.get()
    if (ref.kind === 'game') return f.held.some((h) => h.owners.includes(`${GAME_OWNER}${ref.id}`))
    return f.held.some((h) => h.exe === ref.exe && h.flow === ref.flow && h.owners.includes(MANUAL_OWNER))
  }

  undoRef(ref: AppOutRef): Promise<void> {
    return this.enqueue(async () => {
      if (ref.kind === 'game') {
        this.suspended.add(ref.id)
        const r = await this.releaseOwner(`${GAME_OWNER}${ref.id}`)
        if (r.problems.length > 0) throw new Error(r.problems.join('; '))
        this.gameJournal.delete(ref.id)
        return
      }
      if (!this.held(ref.exe, ref.flow)) return
      this.update(ref.exe, ref.flow, (h) => ({ ...h, owners: h.owners.filter((o) => o !== MANUAL_OWNER), manual: null }))
      const r = await this.settleAll((h) => h.exe === ref.exe && h.flow === ref.flow)
      if (r.problems.length > 0) throw new Error(r.problems.join('; '))
      this.manualJournal.delete(keyOf(ref.exe, ref.flow))
    })
  }

  // ---- the machinery -----------------------------------------------------------------------------------------------

  private async readSupported(): Promise<AppOutReading> {
    const reading = await this.d.backend.read()
    if (!reading.support.ok) throw new Error(reading.support.reason)
    return reading
  }

  private request(app: AppOutReadApp, flow: AppOutFlow, id: string | null): AppOutSetRequest {
    return { pid: app.pid, exe: app.exe, flow, id }
  }

  private manualTarget(exe: string, flow: AppOutFlow): string {
    return `App ${flowWord(flow)} device: ${exe}`
  }

  private gameTarget(gameName: string): string {
    return `App devices for ${gameName}`
  }

  /** Apply every active game's rule to the running apps it does not hold yet. */
  private async applyGames(reading: AppOutReading): Promise<{ applied: number; problems: string[] }> {
    let applied = 0
    const problems: string[] = []
    for (const game of this.active) {
      if (this.suspended.has(game.id)) continue
      const owner = `${GAME_OWNER}${game.id}`
      const changes: Change[] = []
      for (const e of game.entries) {
        const app = reading.apps.find((a) => a.exe === e.app)
        if (!app || isProtectedExe(app.exe, this.d.ownExe, t).protected) continue
        if (this.held(app.exe, 'output')?.owners.includes(owner)) continue
        if (!reading.outputs.some((d) => sameDevice(d.id, e.output.id))) {
          const text = t('appout.err.deviceMissing', { app: app.name, device: e.output.name })
          if (this.errors.get(app.exe) !== text) problems.push(text)
          this.errors.set(app.exe, text)
          continue
        }
        changes.push({ app, flow: 'output', to: { id: e.output.id, name: e.output.name } })
      }
      if (changes.length === 0) continue
      const created = this.journalGame(game, changes, reading)
      for (const c of changes) this.hold(c.app, 'output', choiceOf(c.app.output, reading.outputs), owner, null)
      const results = await this.d.backend.set(changes.map((c) => this.request(c.app, 'output', this.desired(this.held(c.app.exe, 'output') as AppOutHeld).id)))
      let did = 0
      const failed: string[] = []
      results.forEach((r, i) => {
        const c = changes[i] as Change
        if (r.ok) {
          did++
          this.errors.delete(c.app.exe)
          this.restartHint.add(c.app.exe)
          return
        }
        const text = t('appout.err.couldNotSet', { app: c.app.name, error: r.error ?? '' })
        failed.push(text)
        this.errors.set(c.app.exe, text)
        this.release(c.app.exe, 'output', owner)
      })
      applied += did
      problems.push(...failed)
      const id = this.gameJournal.get(game.id)
      if (this.d.recorder && id !== undefined && created) {
        if (did === 0) {
          this.d.recorder.failed(id, failed[0] ?? 'Windows did not change it.')
          this.gameJournal.delete(game.id)
        } else this.d.recorder.applied(id, failed.length > 0 ? clip(`Some could not be set: ${failed.join('; ')}`, 500) : undefined)
      }
    }
    return { applied, problems }
  }

  private journalGame(game: ActiveGame, changes: Change[], reading: AppOutReading): boolean {
    if (!this.d.recorder || this.gameJournal.has(game.id)) return false
    const after = changes.map((c) => `${c.app.name}: ${choiceText(c.to)}`).join('; ')
    const id = this.d.recorder.begin({
      source: 'appout',
      what: clip(`App devices for ${game.name}: ${after}`),
      target: this.gameTarget(game.name),
      before: clip(changes.map((c) => `${c.app.name}: ${choiceText(choiceOf(c.app.output, reading.outputs))}`).join('; ')),
      after: clip(after),
      reversible: 'yes',
      ref: { kind: 'game', id: game.id }
    })
    if (id !== '') this.gameJournal.set(game.id, id)
    return id !== ''
  }

  private settleGameJournal(gameId: string, gameName: string, problems: string[], waiting: string[]): void {
    if (this.gameJournal.has(gameId)) {
      const note = waiting.length > 0 ? `Closed apps are put back the next time they open: ${waiting.join(', ')}` : undefined
      this.d.recorder?.reverted('appout', this.gameTarget(gameName), problems.length === 0 ? { ok: true, ...(note ? { note } : {}) } : { ok: false, error: problems.join('; ') })
    }
    this.gameJournal.delete(gameId)
  }

  /** What an app should have now: the newest running game's device, else the page's choice, else the original. */
  private desired(h: AppOutHeld): AppOutChoice {
    for (const g of [...this.active].reverse()) {
      if (this.suspended.has(g.id) || !h.owners.includes(`${GAME_OWNER}${g.id}`) || h.flow !== 'output') continue
      const e = g.entries.find((x) => x.app === h.exe)
      if (e) return { id: e.output.id, name: e.output.name }
    }
    if (h.owners.includes(MANUAL_OWNER) && h.manual) return h.manual
    return h.original
  }

  /** Take one owner off every record and set each app to what it should have now. */
  private async releaseOwner(owner: string): Promise<{ restored: number; problems: string[]; waiting: string[] }> {
    const mine = this.d.store.get().held.filter((h) => h.owners.includes(owner))
    for (const h of mine) this.update(h.exe, h.flow, (x) => ({ ...x, owners: x.owners.filter((o) => o !== owner) }))
    return this.settleAll((h) => mine.some((m) => m.exe === h.exe && m.flow === h.flow))
  }

  /** Read once, then set every (chosen) record's app to what it should have. Closed apps are marked pending. */
  private async settleAll(only?: (h: AppOutHeld) => boolean): Promise<{ restored: number; problems: string[]; waiting: string[] }> {
    const reading = await this.d.backend.read()
    if (!reading.support.ok) return { restored: 0, problems: [reading.support.reason], waiting: [] }
    return this.settle(reading, this.d.store.get().held.filter((h) => only === undefined || only(h)))
  }

  private settlePending(reading: AppOutReading): Promise<{ restored: number; problems: string[]; waiting: string[] }> {
    return this.settle(reading, this.d.store.get().held.filter((h) => h.pending))
  }

  private async settle(reading: AppOutReading, records: AppOutHeld[]): Promise<{ restored: number; problems: string[]; waiting: string[] }> {
    const out = { restored: 0, problems: [] as string[], waiting: [] as string[] }
    const todo: { h: AppOutHeld; app: AppOutReadApp; to: AppOutChoice }[] = []
    for (const h of records) {
      const app = reading.apps.find((a) => a.exe === h.exe)
      const to = this.desired(h)
      if (!app) {
        if (h.owners.length === 0) {
          if (!h.pending) this.update(h.exe, h.flow, (x) => ({ ...x, pending: true }))
          out.waiting.push(h.name)
        }
        continue
      }
      if (sameDevice(currentOf(app, h.flow), to.id)) {
        this.finish(h)
        out.restored++
        continue
      }
      todo.push({ h, app, to })
    }
    if (todo.length > 0) {
      const results = await this.d.backend.set(todo.map((x) => this.request(x.app, x.h.flow, x.to.id)))
      results.forEach((r, i) => {
        const x = todo[i] as (typeof todo)[number]
        if (r.ok) {
          out.restored++
          this.errors.delete(x.app.exe)
          this.restartHint.add(x.app.exe)
          this.finish(x.h)
        } else {
          // Kept in the record so the next try (or the next start) can still put it back.
          const text = t('appout.err.couldNotPutBack', { app: x.app.name, error: r.error ?? '' })
          out.problems.push(text)
          this.errors.set(x.app.exe, text)
        }
      })
    }
    if (this.d.store.get().held.some((h) => h.pending)) this.startPendingTimer()
    else this.stopPendingTimer()
    return out
  }

  /** The app has what it should: a record nobody holds any more is dropped. */
  private finish(h: AppOutHeld): void {
    const now = this.held(h.exe, h.flow)
    if (!now) return
    if (now.owners.length === 0) this.drop(h.exe, h.flow)
    else if (now.pending) this.update(h.exe, h.flow, (x) => ({ ...x, pending: false }))
  }

  private held(exe: string, flow: AppOutFlow): AppOutHeld | undefined {
    return this.d.store.get().held.find((h) => h.exe === exe && h.flow === flow)
  }

  /** Write down what the app has (once) and add the owner. Written BEFORE the app is changed. */
  private hold(app: AppOutReadApp, flow: AppOutFlow, before: AppOutChoice, owner: string, manual: AppOutChoice | null): void {
    this.d.store.update((f) => {
      const held = [...f.held]
      const i = held.findIndex((h) => h.exe === app.exe && h.flow === flow)
      if (i >= 0) {
        const h = held[i] as AppOutHeld
        held[i] = { ...h, owners: h.owners.includes(owner) ? h.owners : [...h.owners, owner], manual: owner === MANUAL_OWNER ? manual : h.manual, pending: false }
        return { ...f, held }
      }
      const at = (this.d.now?.() ?? new Date()).toISOString()
      return { ...f, held: [...held, { exe: app.exe, flow, name: app.name.slice(0, 120), original: before, owners: [owner], manual: owner === MANUAL_OWNER ? manual : null, pending: false, at }] }
    })
  }

  /** Drop an owner after a change that did not happen: nothing to put back for it. */
  private release(exe: string, flow: AppOutFlow, owner: string): void {
    const h = this.held(exe, flow)
    if (!h) return
    const owners = h.owners.filter((o) => o !== owner)
    if (owners.length === 0 && !h.pending) this.drop(exe, flow)
    else this.update(exe, flow, (x) => ({ ...x, owners }))
  }

  private update(exe: string, flow: AppOutFlow, fn: (h: AppOutHeld) => AppOutHeld): void {
    this.d.store.update((f) => ({ ...f, held: f.held.map((h) => (h.exe === exe && h.flow === flow ? fn(h) : h)) }))
  }

  private drop(exe: string, flow: AppOutFlow): void {
    this.d.store.update((f) => ({ ...f, held: f.held.filter((h) => !(h.exe === exe && h.flow === flow)) }))
  }

  private forgetGame(gameId: string): void {
    const f = this.d.store.get()
    if (f.games[gameId] === undefined || f.held.some((h) => h.owners.includes(`${GAME_OWNER}${gameId}`))) return
    this.d.store.update((x) => ({ ...x, games: Object.fromEntries(Object.entries(x.games).filter(([id]) => id !== gameId)) }))
  }

  // ---- the pending timer and the queue --------------------------------------------------------------------------------

  private timers(): AppOutTimers {
    return this.d.timers ?? { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>) }
  }

  private startPendingTimer(): void {
    if (this.pendingTimer !== null) return
    this.pendingTimer = this.timers().setInterval(() => {
      this.poll().catch((err: unknown) => this.d.reportError?.(msg(err)))
    }, this.d.pendingPollMs ?? 30000)
    ;(this.pendingTimer as { unref?: () => void } | null)?.unref?.()
  }

  private stopPendingTimer(): void {
    if (this.pendingTimer === null) return
    this.timers().clearInterval(this.pendingTimer)
    this.pendingTimer = null
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(() => fn())
    this.chain = run.catch(() => undefined)
    return run
  }
}
