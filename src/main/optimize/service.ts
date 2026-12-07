/**
 * "Optimize my PC": makes the plan, applies the ticked items one by one through the features that own
 * them, and undoes exactly what the last run changed, newest first, through the restore layer.
 *
 * - Start-up items go through StartupService.setEnabled, which writes its own journal line ('startup').
 * - The power plan and boost preset items change a game's boost settings the same way the Game boost
 *   page does (games:save, boost2:setConfig); they are journalled here under the 'optimize' source and
 *   `optimizeOwner` puts them back.
 * - Undo goes through RestoreService.undoOne for every item, so a value changed since is refused with
 *   the reason, exactly as in Doctor › History.
 *
 * One failed item is recorded and shown; the rest still run. Nothing is retried or hidden.
 */
import type { TweakId } from '../../shared/boost2'
import { tweakIdSchema } from '../../shared/boost2'
import type { DoctorCheck } from '../../shared/doctor'
import type { StartupList } from '../../shared/extras'
import type { NeverTouchEntry } from '../../shared/never-touch' // nevertouch
import {
  OPTIMIZE_FILE_VERSION,
  inApplyOrder,
  optimizeFileSchema,
  undoQueue,
  type ApplyRequest,
  type OptimizeFile,
  type OptimizePlan,
  type OptimizePlanItem,
  type OptimizeRun,
  type OptimizeState,
  type RunItem
} from '../../shared/optimize'
import type { JournalEntry, UndoOutcome } from '../../shared/restore'
import { powerPlanChoiceSchema, type PowerPlanChoice } from '../../shared/schemas'
import type { PowerPlan } from '../../shared/types'
import { t } from '../i18n'
import type { RestoreOwner } from '../restore/service'
import type { ChangeRecorder } from '../restore/types'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { SAFE_TWEAKS, buildOptimizePlan, powerState, presetState, type GameLike } from './plan'

export const OPTIMIZE_SPEC: VersionedFileSpec<OptimizeFile> = {
  label: 'optimize.json',
  version: OPTIMIZE_FILE_VERSION,
  schema: optimizeFileSchema,
  migrations: {},
  createDefault: () => ({ version: OPTIMIZE_FILE_VERSION, lastRun: null })
}

/** The game settings the items change: the real one saves data.json / boost2.json, safe mode keeps them in memory. */
export interface GameSettings {
  games(): GameLike[]
  /** The game's basic boost: on/off and the power plan while playing. */
  setBasicBoost(gameId: string, patch: { enabled: boolean; powerPlan?: PowerPlanChoice }): void
  tweaksOf(gameId: string): TweakId[]
  setTweaks(gameId: string, tweaks: readonly TweakId[]): void
}

export interface OptimizeDeps {
  filePath: string
  safeMode: boolean
  settings: GameSettings
  powerPlans: () => Promise<PowerPlan[]>
  startup: {
    list(): Promise<StartupList>
    setEnabled(entryId: string, enabled: boolean): Promise<unknown>
  }
  doctorChecks: () => Promise<DoctorCheck[]>
  helperConnected: () => boolean
  recorder: ChangeRecorder
  /** The newest journal entry for a source and target (to find the line a feature wrote itself). */
  journalEntries: () => readonly JournalEntry[]
  /** RestoreService.undoOne: undo one journal entry through its owner. */
  undoEntry: (journalId: string) => Promise<UndoOutcome>
  now: () => Date
  newId: () => string
  log: (line: string) => void
  /** Something changed that other pages show (games, boost settings). */
  changed?: () => void
  /** nevertouch: the owner's never-touch list (data.json settings). Absent: none. */
  neverTouch?: () => readonly NeverTouchEntry[]
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class OptimizeService {
  private readonly store: VersionedStore<OptimizeFile>
  private plan: OptimizePlan | null = null
  private busy = false

  constructor(private readonly d: OptimizeDeps) {
    this.store = VersionedStore.open(d.filePath, OPTIMIZE_SPEC)
  }

  state(): OptimizeState {
    return { lastRun: this.store.get().lastRun, loadError: this.store.loadError, safeMode: this.d.safeMode, busy: this.busy }
  }

  resetBroken(): OptimizeState {
    const aside = this.store.resetBroken()
    this.d.log(`optimize: optimize.json could not be read; kept as ${aside}`)
    return this.state()
  }

  // ---- the plan -----------------------------------------------------------------------------------

  async makePlan(): Promise<OptimizePlan> {
    const problems: string[] = []
    const read = async <T>(what: string, fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn()
      } catch (err) {
        problems.push(t('optimize.problem.read', { what, error: msg(err) }))
        this.d.log(`optimize: could not read ${what}: ${msg(err)}`)
        return null
      }
    }
    const [plans, startup, doctor] = await Promise.all([
      read(t('optimize.problem.powerPlans'), () => this.d.powerPlans()),
      read(t('optimize.problem.startup'), () => this.d.startup.list()),
      read(t('optimize.problem.doctor'), () => this.d.doctorChecks())
    ])
    const at = this.d.now().toISOString()
    this.plan = buildOptimizePlan({
      id: `p-${this.d.newId()}`,
      at,
      games: this.d.settings.games(),
      tweaksOf: (id) => this.d.settings.tweaksOf(id),
      plans,
      startup,
      doctor,
      helperConnected: this.d.helperConnected(),
      problems,
      safeMode: this.d.safeMode,
      neverTouch: this.d.neverTouch?.() ?? [] // nevertouch
    })
    return this.plan
  }

  // ---- apply ----------------------------------------------------------------------------------------

  async apply(req: ApplyRequest): Promise<OptimizeState> {
    if (this.busy) throw new Error(t('optimize.err.busy'))
    if (this.store.loadError) throw new Error(this.store.loadError)
    const plan = this.plan
    if (!plan || plan.id !== req.planId) throw new Error(t('optimize.err.planOld'))
    const wanted = new Set(req.itemIds)
    const unknown = req.itemIds.filter((id) => !plan.items.some((i) => i.id === id))
    if (unknown.length > 0) throw new Error(t('optimize.err.unknownItem', { ids: unknown.join(', ') }))
    if (wanted.size === 0) throw new Error(t('optimize.err.nothingTicked'))

    this.busy = true
    this.plan = null // a plan is applied once
    try {
      const run: OptimizeRun = { id: `r-${this.d.newId()}`, at: this.d.now().toISOString(), safeMode: this.d.safeMode, items: [], undoneAt: null }
      for (const item of inApplyOrder(plan.items.filter((i) => wanted.has(i.id)))) {
        const done = await this.applyOne(item)
        run.items.push(done)
        // Written after every item, so a crash in the middle still leaves "Undo everything" knowing what was done.
        this.store.update((f) => ({ ...f, lastRun: run }))
        this.d.log(`optimize: ${item.id} ${done.status}${done.error ? `: ${done.error}` : ''}`)
      }
      this.d.changed?.()
    } finally {
      this.busy = false
    }
    return this.state()
  }

  private async applyOne(item: OptimizePlanItem): Promise<RunItem> {
    const base = { itemId: item.id, kind: item.kind, subject: item.subject, target: item.target, undo: null }
    try {
      switch (item.kind) {
        case 'startup':
          return { ...base, ...(await this.applyStartup(item)) }
        case 'powerPlan':
          return { ...base, ...this.applyPower(item) }
        case 'boostPreset':
          return { ...base, ...this.applyPreset(item) }
      }
    } catch (err) {
      return { ...base, status: 'failed', journalId: null, error: msg(err), before: item.before, after: item.after }
    }
  }

  private async applyStartup(item: OptimizePlanItem): Promise<Omit<RunItem, 'itemId' | 'kind' | 'subject' | 'target' | 'undo'>> {
    const entryId = item.id.slice('startup:'.length)
    const entry = (await this.d.startup.list()).entries.find((e) => e.id === entryId)
    if (!entry) throw new Error(t('optimize.err.startupGone'))
    if (!entry.enabled) return { status: 'skipped', journalId: null, error: t('optimize.skip.alreadyOff'), before: 'off', after: 'off' }
    await this.d.startup.setEnabled(entryId, false)
    const target = `startup ${entryId}`
    const line = [...this.d.journalEntries()].reverse().find((e) => e.source === 'startup' && e.target === target && (e.status === 'persistent' || e.status === 'applied'))
    if (!line) throw new Error(t('optimize.err.noJournal'))
    return { status: 'applied', journalId: line.id, error: null, before: 'on', after: 'off' }
  }

  private game(gameId: string): GameLike {
    const g = this.d.settings.games().find((x) => x.id === gameId)
    if (!g) throw new Error(t('optimize.err.gameGone'))
    return g
  }

  /** Journal first, then the change; the line says how it ended. */
  private journalled(item: OptimizePlanItem, what: string, before: string, after: string, ref: Record<string, unknown>, change: () => void): string {
    const jid = this.d.recorder.begin({ source: 'optimize', what, target: item.target, before, after, reversible: 'yes', persistent: true, ref })
    try {
      change()
    } catch (err) {
      if (jid) this.d.recorder.failed(jid, msg(err))
      throw err
    }
    if (jid) this.d.recorder.applied(jid)
    return jid
  }

  private applyPower(item: OptimizePlanItem): Omit<RunItem, 'itemId' | 'kind' | 'subject' | 'target' | 'undo'> {
    const gameId = item.id.slice('powerPlan:'.length)
    const g = this.game(gameId)
    const powerPlan: PowerPlanChoice = g.boost.powerPlan === 'none' ? 'high' : g.boost.powerPlan
    const before = powerState(g.boost.enabled, g.boost.powerPlan)
    const after = powerState(true, powerPlan)
    if (before === after) return { status: 'skipped', journalId: null, error: t('optimize.skip.nothingToDo'), before, after }
    const jid = this.journalled(
      item,
      t('optimize.journal.power', { game: g.name }),
      before,
      after,
      { kind: 'powerPlan', gameId, enabled: g.boost.enabled, powerPlan: g.boost.powerPlan },
      () => this.d.settings.setBasicBoost(gameId, { enabled: true, powerPlan })
    )
    return { status: 'applied', journalId: jid || null, error: null, before, after }
  }

  private applyPreset(item: OptimizePlanItem): Omit<RunItem, 'itemId' | 'kind' | 'subject' | 'target' | 'undo'> {
    const gameId = item.id.slice('boostPreset:'.length)
    const g = this.game(gameId)
    const tweaks = this.d.settings.tweaksOf(gameId)
    if (tweaks.length > 0) return { status: 'skipped', journalId: null, error: t('optimize.skip.presetSet', { count: tweaks.length }), before: presetState(g.boost.enabled, tweaks), after: presetState(g.boost.enabled, tweaks) }
    const before = presetState(g.boost.enabled, tweaks)
    const after = presetState(true, SAFE_TWEAKS)
    const jid = this.journalled(
      item,
      t('optimize.journal.preset', { game: g.name }),
      before,
      after,
      { kind: 'boostPreset', gameId, enabled: g.boost.enabled, tweaks },
      () => {
        // The same two saves as the Game boost page's "Recommended setup": the basic boost switch, then the preset.
        if (!g.boost.enabled) this.d.settings.setBasicBoost(gameId, { enabled: true })
        this.d.settings.setTweaks(gameId, SAFE_TWEAKS)
      }
    )
    return { status: 'applied', journalId: jid || null, error: null, before, after }
  }

  // ---- undo everything ----------------------------------------------------------------------------------

  async undoAll(): Promise<OptimizeState> {
    if (this.busy) throw new Error(t('optimize.err.busy'))
    const run = this.store.get().lastRun
    if (!run) throw new Error(t('optimize.err.noRun'))
    const queue = undoQueue(run)
    if (queue.length === 0) throw new Error(t('optimize.err.nothingToUndo'))
    this.busy = true
    try {
      const results = new Map<string, RunItem['undo']>()
      for (const item of queue) {
        let undo: NonNullable<RunItem['undo']>
        try {
          const o = await this.d.undoEntry(item.journalId as string)
          undo = { result: o.result, reason: o.reason, at: this.d.now().toISOString() }
        } catch (err) {
          undo = { result: 'failed', reason: msg(err), at: this.d.now().toISOString() }
        }
        results.set(item.itemId, undo)
        this.d.log(`optimize: undo ${item.itemId}: ${undo.result}${undo.reason ? ` (${undo.reason})` : ''}`)
      }
      const at = this.d.now().toISOString()
      this.store.update((f) => {
        const cur = f.lastRun
        if (!cur || cur.id !== run.id) return f
        return { ...f, lastRun: { ...cur, undoneAt: at, items: cur.items.map((i) => (results.has(i.itemId) ? { ...i, undo: results.get(i.itemId) ?? null } : i)) } }
      })
      this.d.changed?.()
    } finally {
      this.busy = false
    }
    return this.state()
  }

  // ---- the journal owner for the 'optimize' source ----------------------------------------------------------

  /** "Now", worded like the entry's before / after; null when the game is gone. */
  currentFor(e: JournalEntry): string | null {
    const ref = readRef(e)
    const g = this.d.settings.games().find((x) => x.id === ref.gameId)
    if (!g) return null
    return ref.kind === 'powerPlan' ? powerState(g.boost.enabled, g.boost.powerPlan) : presetState(g.boost.enabled, this.d.settings.tweaksOf(g.id))
  }

  undoEntry(e: JournalEntry): void {
    const ref = readRef(e)
    this.game(ref.gameId)
    if (ref.kind === 'powerPlan') {
      this.d.settings.setBasicBoost(ref.gameId, { enabled: ref.enabled, powerPlan: ref.powerPlan })
    } else {
      this.d.settings.setTweaks(ref.gameId, ref.tweaks)
      this.d.settings.setBasicBoost(ref.gameId, { enabled: ref.enabled })
    }
    this.d.changed?.()
  }
}

type OptimizeRef = { kind: 'powerPlan'; gameId: string; enabled: boolean; powerPlan: PowerPlanChoice } | { kind: 'boostPreset'; gameId: string; enabled: boolean; tweaks: TweakId[] }

function readRef(e: JournalEntry): OptimizeRef {
  const r = e.ref
  if (!r || typeof r['gameId'] !== 'string' || typeof r['enabled'] !== 'boolean') throw new Error(t('optimize.err.badRef'))
  if (r['kind'] === 'powerPlan') return { kind: 'powerPlan', gameId: r['gameId'], enabled: r['enabled'], powerPlan: powerPlanChoiceSchema.parse(r['powerPlan']) }
  if (r['kind'] === 'boostPreset') return { kind: 'boostPreset', gameId: r['gameId'], enabled: r['enabled'], tweaks: tweakIdSchema.array().parse(r['tweaks']) }
  throw new Error(t('optimize.err.badRef'))
}

/** How the restore layer reads and undoes an 'optimize' line: through the service above. */
export function optimizeOwner(svc: OptimizeService): RestoreOwner {
  return {
    source: 'optimize',
    current: async (e) => svc.currentFor(e),
    undo: async (e) => svc.undoEntry(e)
  }
}

/** Safe mode: the game settings are read from the app, but every change stays in memory. */
export function memoryGameSettings(real: Pick<GameSettings, 'games' | 'tweaksOf'>): GameSettings {
  const boost = new Map<string, { enabled: boolean; powerPlan: PowerPlanChoice }>()
  const tweaks = new Map<string, TweakId[]>()
  return {
    games: () => real.games().map((g) => ({ ...g, boost: { ...g.boost, ...(boost.get(g.id) ?? {}) } })),
    setBasicBoost: (id, patch) => {
      const g = real.games().find((x) => x.id === id)
      if (!g) throw new Error(t('optimize.err.gameGone'))
      const cur = boost.get(id) ?? { enabled: g.boost.enabled, powerPlan: g.boost.powerPlan }
      boost.set(id, { enabled: patch.enabled, powerPlan: patch.powerPlan ?? cur.powerPlan })
    },
    tweaksOf: (id) => tweaks.get(id) ?? real.tweaksOf(id),
    setTweaks: (id, list) => void tweaks.set(id, [...list])
  }
}
