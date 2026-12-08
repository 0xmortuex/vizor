/**
 * nvprofile: per-game NVIDIA driver settings. Reads a game's driver profile, changes one group of settings
 * (journal first, then the admin helper writes, then the read-back is checked) and undoes a change through
 * the restore layer, so History and the game's panel stay one timeline.
 *
 * Nothing is shown or read on a PC without an NVIDIA card (the graphics adapters come from the driver
 * check's detection). No data file of its own: the change journal holds what each change replaced.
 */
import {
  FRL_MAX, // drift
  NV_DEFAULT, // drift
  journalTarget,
  NV_GROUP_DEFS,
  NV_GROUPS,
  nvJournalRefSchema,
  opsForChoice,
  opsMismatch,
  opsToRestore,
  expectedAfter,
  sameStates,
  sourceOf,
  currentChoice,
  statesText,
  type NvChoice,
  type NvGpu,
  type NvGroup,
  type NvGroupView,
  type NvJournalRef,
  type NvProfileSnapshot,
  type NvRead,
  type NvSettingState
} from '../../shared/nvprofile'
import { isUndoable, type JournalEntry, type UndoOutcome } from '../../shared/restore'
import type { RestoreOwner } from '../restore/service'
import type { ChangeRecorder } from '../restore/types'
import type { DrsBackend } from './backend'
import { t } from '../i18n'

export interface NvGame {
  id: string
  name: string
  exe: string
}

export interface NvProfileDeps {
  safeMode: boolean
  /** The graphics adapters' vendors (the driver check's detection); raises when they cannot be read. */
  gpuVendors: () => Promise<string[]>
  games: () => readonly NvGame[]
  backend: DrsBackend
  recorder: ChangeRecorder
  /** The change journal's entries, oldest first. */
  journalEntries: () => readonly JournalEntry[]
  /** History's undo of one entry (RestoreService.undoOne), which calls this feature's owner. */
  undoEntry: (entryId: string) => Promise<UndoOutcome>
  log: (line: string) => void
}

const APP_IDS = NV_GROUPS.filter((g) => NV_GROUP_DEFS[g].scope === 'app').flatMap((g) => NV_GROUP_DEFS[g].ids)
const BASE_IDS = NV_GROUPS.filter((g) => NV_GROUP_DEFS[g].scope === 'base').flatMap((g) => NV_GROUP_DEFS[g].ids)

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class NvProfileService {
  private chain: Promise<unknown> = Promise.resolve()

  constructor(private readonly d: NvProfileDeps) {}

  /** One write at a time: two changes must not read the same "before". */
  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn)
    this.chain = next.catch(() => undefined)
    return next
  }

  private game(gameId: string): NvGame {
    const g = this.d.games().find((x) => x.id === gameId)
    if (!g) throw new Error(t('nvprofile.err.noGame'))
    return g
  }

  private async gpu(): Promise<{ gpu: NvGpu; error: string | null }> {
    try {
      const vendors = await this.d.gpuVendors()
      return { gpu: vendors.includes('nvidia') ? 'nvidia' : 'none', error: null }
    } catch (err) {
      this.d.log(`nvprofile: the graphics adapters could not be read: ${msg(err)}`)
      return { gpu: 'unknown', error: msg(err) }
    }
  }

  private async requireNvidia(): Promise<void> {
    const g = await this.gpu()
    if (g.gpu !== 'nvidia') throw new Error(g.error === null ? t('nvprofile.err.noNvidia') : t('nvprofile.err.gpuUnknown', { error: g.error }))
  }

  async snapshot(gameId: string): Promise<NvProfileSnapshot> {
    const game = this.game(gameId)
    const g = await this.gpu()
    const base: NvProfileSnapshot = { gpu: g.gpu, gpuError: g.error, safeMode: this.d.safeMode, gameId, exe: game.exe, profile: null, baseProfile: null, groups: [], readError: null }
    if (g.gpu !== 'nvidia') return base
    let app: NvRead
    let baseRead: NvRead
    try {
      const reads = await this.d.backend.read(game.exe, [
        { scope: 'app', ids: APP_IDS },
        { scope: 'base', ids: BASE_IDS }
      ])
      if (reads.length !== 2) throw new Error('the driver answered for the wrong number of profiles')
      ;[app, baseRead] = reads as [NvRead, NvRead]
    } catch (err) {
      this.d.log(`nvprofile: reading the NVIDIA profile of ${game.exe} failed: ${msg(err)}`)
      return { ...base, readError: msg(err) }
    }
    const groups: NvGroupView[] = NV_GROUPS.map((group) => {
      const def = NV_GROUP_DEFS[group]
      const from = def.scope === 'base' ? baseRead : app
      const states = def.ids.map((id) => from.states.find((s) => s.id === id)).filter((s): s is NvSettingState => s !== undefined)
      return { group, states, choice: currentChoice(group, states), source: sourceOf(states), undo: this.undoFor(game.exe, group) }
    })
    return { ...base, profile: app.profile, baseProfile: baseRead.profile, groups }
  }

  /** The newest change Vizor made to this group that is still on. */
  private undoFor(exe: string, group: NvGroup): NvGroupView['undo'] {
    const target = journalTarget(exe, group)
    const entries = this.d.journalEntries()
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i] as JournalEntry
      if (e.source !== 'nvprofile' || e.target !== target) continue
      return isUndoable(e) ? { entryId: e.id, at: e.at, before: e.before } : null
    }
    return null
  }

  private async readGroup(exe: string, group: NvGroup): Promise<NvRead> {
    const def = NV_GROUP_DEFS[group]
    const [r] = await this.d.backend.read(exe, [{ scope: def.scope, ids: def.ids }])
    if (!r) throw new Error('the driver gave no answer')
    return r
  }

  /** Change one group of one game's settings (or the global shader cache). */
  set(gameId: string, choice: NvChoice): Promise<NvProfileSnapshot> {
    return this.queue(async () => {
      await this.requireNvidia()
      const game = this.game(gameId)
      const def = NV_GROUP_DEFS[choice.group]
      const ops = opsForChoice(choice.group, choice.value)
      const current = await this.readGroup(game.exe, choice.group)
      const before = current.states
      const expected = expectedAfter(before, ops)
      if (sameStates(expected, before)) return this.snapshot(gameId)
      // Refuse before anything is written when the earlier value could not be put back exactly.
      try {
        opsToRestore(before)
      } catch (err) {
        throw new Error(t('nvprofile.err.cannotUndo', { error: msg(err) }), { cause: err })
      }
      const ref: NvJournalRef = { exe: game.exe, scope: def.scope, group: choice.group, before, created: def.scope === 'app' && current.profile === null }
      const target = journalTarget(game.exe, choice.group)
      const what = def.scope === 'base' ? t('nvprofile.journal.whatBase', { setting: t(`nvprofile.group.${choice.group}.title`) }) : t('nvprofile.journal.what', { setting: t(`nvprofile.group.${choice.group}.title`), game: game.name })
      const jid = this.d.recorder.begin({ source: 'nvprofile', what, target, before: statesText(before), after: statesText(expected), reversible: 'yes', persistent: true, ref })
      let after: NvSettingState[]
      try {
        after = (await this.d.backend.apply(game.exe, def.scope, ops)).states
      } catch (err) {
        // Nothing was saved: the helper saves only after every setting was written.
        this.d.recorder.failed(jid, msg(err))
        this.d.log(`nvprofile: ${what} failed: ${msg(err)}`)
        throw err
      }
      // Saved: the entry stays undoable even when the driver kept something else than asked.
      const afterText = statesText(after)
      if (afterText !== statesText(expected)) this.d.recorder.amended('nvprofile', target, { what, after: afterText })
      const wrong = opsMismatch(after, ops)
      this.d.recorder.applied(jid, wrong !== null ? wrong : ref.created ? t('nvprofile.journal.created', { exe: game.exe }) : undefined)
      this.d.log(`nvprofile: ${what}: ${statesText(before)} -> ${afterText}`)
      if (wrong !== null) throw new Error(t('nvprofile.err.readBack', { detail: wrong }))
      return this.snapshot(gameId)
    })
  }

  /** Undo one of this game's changes (through History, so both show the same). */
  async undo(gameId: string, entryId: string): Promise<NvProfileSnapshot> {
    const game = this.game(gameId)
    const e = this.d.journalEntries().find((x) => x.id === entryId)
    if (!e || e.source !== 'nvprofile') throw new Error(t('nvprofile.err.noEntry'))
    const ref = nvJournalRefSchema.parse(e.ref)
    if (ref.exe.toLowerCase() !== game.exe.toLowerCase() && ref.scope === 'app') throw new Error(t('nvprofile.err.noEntry'))
    const outcome = await this.d.undoEntry(entryId)
    if (outcome.result !== 'restored' && outcome.result !== 'already-back') throw new Error(outcome.reason ?? t('nvprofile.err.undoFailed'))
    return this.snapshot(gameId)
  }

  // drift: begin
  /**
   * drift: write the settings a journal line says Vizor set again (a driver update reset the profile), through
   * the admin helper, and check the read-back. The choice is found among the group's choices whose result from
   * the line's "before" is worded exactly like the line's "after"; nothing is guessed.
   */
  reapplyFor(e: JournalEntry): Promise<void> {
    return this.queue(async () => {
      await this.requireNvidia()
      const r = nvJournalRefSchema.safeParse(e.ref)
      if (!r.success) throw new Error(t('nvprofile.err.badRef'))
      const ref = r.data
      const def = NV_GROUP_DEFS[ref.group]
      const values = [NV_DEFAULT, ...(def.choices ?? Array.from({ length: FRL_MAX + 1 }, (_, i) => String(i)))]
      const ops = values.map((v) => opsForChoice(ref.group, v)).find((o) => statesText(expectedAfter(ref.before, o)) === e.after)
      if (!ops) throw new Error(t('drift.err.nvValue', { after: e.after }))
      const result = await this.d.backend.apply(ref.exe, ref.scope, ops)
      const wrong = opsMismatch(result.states, ops)
      if (wrong !== null) throw new Error(t('nvprofile.err.readBack', { detail: wrong }))
      this.d.log(`nvprofile: ${e.target} written again (drift): ${statesText(result.states)}`)
    })
  }
  // drift: end

  /** How the restore layer reads and undoes this feature's entries. */
  owner(): RestoreOwner {
    const refOf = (e: JournalEntry): NvJournalRef => {
      const r = nvJournalRefSchema.safeParse(e.ref)
      if (!r.success) throw new Error(t('nvprofile.err.badRef'))
      return r.data
    }
    return {
      source: 'nvprofile',
      current: async (e) => {
        const ref = refOf(e)
        const [r] = await this.d.backend.read(ref.exe, [{ scope: ref.scope, ids: ref.before.map((s) => s.id) }])
        return r ? statesText(r.states) : null
      },
      undo: (e) =>
        this.queue(async () => {
          const ref = refOf(e)
          const ops = opsToRestore(ref.before)
          const result = await this.d.backend.apply(ref.exe, ref.scope, ops)
          const wrong = opsMismatch(result.states, ops)
          if (wrong !== null) throw new Error(t('nvprofile.err.readBack', { detail: wrong }))
          this.d.log(`nvprofile: put back ${e.target}: ${statesText(result.states)}`)
        })
    }
  }
}
