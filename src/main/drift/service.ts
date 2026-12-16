/**
 * drift: finds the persistent tweaks Windows (an update, another app) quietly undid, tells the person, and
 * re-applies them on request (or by itself when they chose "Re-apply automatically").
 *
 * - The baseline is the change journal (`trackedEntries`). Reading is read-only and goes through the restore
 *   owners (the History tab's "now"); a line without a reader is listed as "can't check".
 * - Re-applying goes through the feature's own service (`DriftApplier`), which writes the value with the same
 *   helper path it used the first time and reads it back. The journal gets a new line for it, written before
 *   the change (with the original "before" and the same undo record, so Undo still puts back the value from
 *   before Vizor's first change); when it worked, the old line is settled as "Windows changed it back".
 * - Runs shortly after Vizor starts, every few hours, and at once when the Windows build changed (an update).
 * - Own file drift.json (VersionedStore). Every call runs through one queue.
 */
import path from 'node:path'
import {
  DRIFT_BUILD_POLL_MS,
  DRIFT_CHECK_EVERY_MS,
  DRIFT_FILE,
  DRIFT_FILE_VERSION,
  DRIFT_IGNORED_MAX,
  DRIFT_FIXED_MAX, // weekly
  DRIFT_START_DELAY_MS,
  defaultDriftFile,
  detectUpdate,
  driftFileSchema,
  driftHeadline,
  isCheckedSource,
  judge,
  likelyUpdate,
  reapplyHeadline,
  trackedEntries,
  type DriftFile,
  type DriftItem,
  type DriftMode,
  type DriftOutcome,
  type DriftReapplyResult,
  type DriftSnapshot,
  type DriftTrigger
} from '../../shared/drift'
import type { JournalEntry, JournalSource } from '../../shared/restore'
import type { ChangeJournal } from '../restore/journal'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'

export const DRIFT_SPEC: VersionedFileSpec<DriftFile> = {
  label: DRIFT_FILE,
  version: DRIFT_FILE_VERSION,
  schema: driftFileSchema,
  migrations: {},
  createDefault: defaultDriftFile
}

/** How one feature re-applies a line of its own. Writes through the feature's own helper path; raises with a plain reason. */
export interface DriftApplier {
  source: JournalSource
  /** A reason the feature cannot be checked or changed right now (an A/B test running), or null. */
  busy?(): string | null
  reapply(e: JournalEntry): Promise<void>
}

export interface DriftDeps {
  dataDir: string
  journal: Pick<ChangeJournal, 'entries' | 'find' | 'begin' | 'applied' | 'failed' | 'settle'>
  /** The value now, worded like the line's before / after (RestoreService.inspect). Never changes anything. */
  read(e: JournalEntry): Promise<{ now: string | null; problem: string | null }>
  appliers: readonly DriftApplier[]
  /** The Windows build ("26100.2605") and when Windows last started; null parts when they cannot be read. */
  osInfo(): Promise<{ build: string | null; bootAt: string | null }>
  now(): Date
  lang(): 'en' | 'tr'
  safeMode: boolean
  /** A notification (the bell and, if its kind is on, Windows). */
  notify(title: string, body: string): void
  /** A date in the app's language ("8 Dec"). */
  dayText(iso: string): string
  log(line: string): void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class DriftService {
  private readonly store: VersionedStore<DriftFile>
  private readonly appliers = new Map<JournalSource, DriftApplier>()
  private chain: Promise<unknown> = Promise.resolve()
  private checking = false
  /** The result of the last check, by entry id (the page's lists). */
  private items: DriftItem[] = []
  private lastReapply: DriftReapplyResult | null = null
  private timers: NodeJS.Timeout[] = []

  constructor(private readonly d: DriftDeps) {
    this.store = VersionedStore.open(path.join(d.dataDir, DRIFT_FILE), DRIFT_SPEC)
    if (this.store.loadError) d.log(`drift: ${this.store.loadError}`)
    for (const a of d.appliers) this.appliers.set(a.source, a)
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work)
    this.chain = run.catch(() => undefined)
    return run
  }

  private file(): DriftFile {
    return this.store.get()
  }

  /** weekly: when tweaks were re-applied (for the weekly recap's "Vizor fixed"). */
  fixedAt(): readonly string[] {
    return this.file().fixed ?? []
  }

  private update(change: (f: DriftFile) => DriftFile): void {
    if (this.store.loadError) throw new Error(t('drift.err.broken', { error: this.store.loadError }))
    this.store.update(change)
  }

  // ---- the schedule ------------------------------------------------------------------------------------------

  /** A check shortly after the start, a full check every few hours, and a look at the Windows build in between. */
  start(): void {
    this.stop()
    const startCheck = setTimeout(() => this.background('start'), DRIFT_START_DELAY_MS)
    const every = setInterval(() => this.background('timer'), DRIFT_CHECK_EVERY_MS)
    const build = setInterval(() => void this.pollBuild(), DRIFT_BUILD_POLL_MS)
    for (const x of [startCheck, every, build]) x.unref?.()
    this.timers = [startCheck, every, build]
  }

  stop(): void {
    for (const x of this.timers) clearTimeout(x)
    this.timers = []
  }

  private background(trigger: DriftTrigger): void {
    this.check(trigger).catch((err: unknown) => this.d.log(`drift: the ${trigger} check failed: ${msg(err)}`))
  }

  /** Reads only the Windows build; a new one starts a full check. */
  async pollBuild(): Promise<boolean> {
    let build: string | null
    try {
      build = (await this.d.osInfo()).build
    } catch (err) {
      this.d.log(`drift: the Windows build could not be read: ${msg(err)}`)
      return false
    }
    const seen = this.file().seen.build
    if (build === null || seen === null || build === seen) return false
    await this.check('update')
    return true
  }

  // ---- reading -----------------------------------------------------------------------------------------------

  snapshot(): DriftSnapshot {
    const f = this.file()
    // A line undone or changed inside Vizor since the check is no longer listed.
    const still = new Set(trackedEntries(this.d.journal.entries()).map((e) => e.id))
    const ignored = new Set(f.ignored.map((i) => i.entryId))
    const live = this.items.filter((i) => still.has(i.entryId) && !ignored.has(i.entryId))
    const drifted = live.filter((i) => i.state === 'drifted')
    return {
      mode: f.mode,
      checking: this.checking,
      lastCheck: f.lastCheck,
      drifted,
      ok: live.filter((i) => i.state === 'ok'),
      cant: live.filter((i) => i.state === 'cant'),
      ignored: f.ignored,
      update: f.update,
      cause: likelyUpdate(f.update, drifted),
      build: f.seen.build,
      bootAt: f.seen.bootAt,
      lastReapply: this.lastReapply,
      loadError: this.store.loadError,
      safeMode: this.d.safeMode
    }
  }

  private async inspect(e: JournalEntry): Promise<DriftItem> {
    const base = { entryId: e.id, source: e.source, what: e.what, target: e.target, expected: e.after, appliedAt: e.at }
    if (!isCheckedSource(e.source) || !this.appliers.has(e.source)) return { ...base, now: null, state: 'cant', cant: 'noReader', detail: null }
    const busy = this.appliers.get(e.source)?.busy?.() ?? null
    if (busy) return { ...base, now: null, state: 'cant', cant: 'busy', detail: busy }
    let read: { now: string | null; problem: string | null }
    try {
      read = await this.d.read(e)
    } catch (err) {
      read = { now: null, problem: msg(err) }
    }
    const v = judge(e, read, this.d.lang(), this.file().okLang[e.id])
    return { ...base, now: read.now, state: v.state, cant: v.cant, detail: read.problem }
  }

  /** Read every tracked line now. Tells the person about newly undone ones, or re-applies them in automatic mode. */
  check(trigger: DriftTrigger): Promise<DriftSnapshot> {
    return this.queue(async () => {
      this.checking = true
      try {
        await this.runCheck(trigger)
      } finally {
        this.checking = false
      }
      return this.snapshot()
    })
  }

  private async runCheck(trigger: DriftTrigger): Promise<void> {
    const now = this.d.now()
    // The outcome of the last re-apply is shown until the next check of its own.
    if (trigger !== 'reapply') this.lastReapply = null
    let os: { build: string | null; bootAt: string | null } = { build: null, bootAt: null }
    let osError: string | null = null
    try {
      os = await this.d.osInfo()
    } catch (err) {
      osError = t('drift.err.os', { error: msg(err) })
      this.d.log(`drift: ${osError}`)
    }
    const f0 = this.file()
    const update = detectUpdate(f0.seen, os.build, os.bootAt, now)
    if (update) this.d.log(`drift: Windows build ${update.previous} -> ${update.build} (an update; Windows started ${update.at})`)

    const ignored = new Set(f0.ignored.map((i) => i.entryId))
    const tracked = trackedEntries(this.d.journal.entries()).filter((e) => !ignored.has(e.id))
    const items: DriftItem[] = []
    for (const e of tracked) items.push(await this.inspect(e))
    this.items = items

    const lang = this.d.lang()
    const trackedIds = new Set(tracked.map((e) => e.id))
    const drifted = items.filter((i) => i.state === 'drifted')
    const fresh = drifted.filter((i) => !f0.notified.includes(i.entryId))
    this.update((f) => {
      const okLang: DriftFile['okLang'] = {}
      for (const [id, l] of Object.entries(f.okLang)) if (trackedIds.has(id)) okLang[id] = l
      for (const i of items) if (i.state === 'ok') okLang[i.entryId] = lang
      return {
        ...f,
        seen: { build: os.build ?? f.seen.build, bootAt: os.bootAt ?? f.seen.bootAt },
        update: update ?? f.update,
        okLang,
        // Only the lines still undone stay "told": one that comes back and is undone again is told again.
        notified: drifted.map((i) => i.entryId),
        lastCheck: { at: now.toISOString(), trigger, error: osError }
      }
    })
    this.d.log(`drift: ${trigger} check: ${items.length} tracked, ${drifted.length} undone, ${items.filter((i) => i.state === 'cant').length} can't be checked`)
    if (fresh.length === 0) return

    const cause = likelyUpdate(this.file().update, fresh)
    if (this.file().mode === 'auto') {
      const r = await this.reapplyNow(fresh.map((i) => i.entryId), true)
      const lines = r.outcomes.map((o) => (o.result === 'failed' ? t('drift.notice.lineFailed', { what: o.what, error: o.error ?? '' }) : t('drift.notice.lineDone', { what: o.what })))
      this.d.notify(reapplyHeadline(r, t), lines.join('\n'))
      return
    }
    this.d.notify(driftHeadline(fresh.length, cause, t, this.d.dayText), [...fresh.map((i) => `• ${i.what}`), t('drift.notice.ask')].join('\n'))
  }

  // ---- re-applying ------------------------------------------------------------------------------------------

  /** Re-apply these lines, each on its own: one failure does not stop the rest. */
  reapply(ids: readonly string[]): Promise<DriftSnapshot> {
    return this.queue(async () => {
      await this.reapplyNow(ids, false)
      // Read everything again, so a re-applied line is listed as fine under its new journal line.
      await this.runCheck('reapply')
      return this.snapshot()
    })
  }

  private async reapplyNow(ids: readonly string[], automatic: boolean): Promise<DriftReapplyResult> {
    if (this.store.loadError) throw new Error(t('drift.err.broken', { error: this.store.loadError }))
    const tracked = new Map(trackedEntries(this.d.journal.entries()).map((e) => [e.id, e]))
    const outcomes: DriftOutcome[] = []
    for (const id of ids) {
      const e = tracked.get(id)
      if (!e) {
        const gone = this.d.journal.find(id)
        outcomes.push({ entryId: id, what: gone?.what ?? id, result: 'failed', error: t('drift.err.notTracked') })
        continue
      }
      outcomes.push(await this.reapplyOne(e))
    }
    const r: DriftReapplyResult = {
      at: this.d.now().toISOString(),
      outcomes,
      reapplied: outcomes.filter((o) => o.result !== 'failed').length,
      failed: outcomes.filter((o) => o.result === 'failed').length,
      automatic
    }
    this.lastReapply = r
    // The page's lists follow at once: a re-applied line is fine now, a failed one stays listed.
    const done = new Set(outcomes.filter((o) => o.result !== 'failed').map((o) => o.entryId))
    this.items = this.items.filter((i) => !done.has(i.entryId))
    const live = new Set(trackedEntries(this.d.journal.entries()).map((e) => e.id))
    const fixed = outcomes.filter((o) => o.result === 'reapplied').map(() => r.at) // weekly
    this.update((f) => ({ ...f, notified: f.notified.filter((n) => live.has(n) && !done.has(n)), ...(fixed.length > 0 ? { fixed: [...(f.fixed ?? []), ...fixed].slice(-DRIFT_FIXED_MAX) } : {}) }))
    return r
  }

  private async reapplyOne(e: JournalEntry): Promise<DriftOutcome> {
    const base = { entryId: e.id, what: e.what }
    const applier = this.appliers.get(e.source)
    if (!applier || !isCheckedSource(e.source)) return { ...base, result: 'failed', error: t('drift.err.noApplier', { source: t(`doctor.source.${e.source}`) }) }
    const busy = applier.busy?.() ?? null
    if (busy) return { ...base, result: 'failed', error: busy }
    let before: { now: string | null; problem: string | null }
    try {
      before = await this.d.read(e)
    } catch (err) {
      before = { now: null, problem: msg(err) }
    }
    if (before.now === e.after) return { ...base, result: 'already', error: null }
    const at = this.d.now().toISOString()
    let jid: string
    try {
      // Written before the change; raises when the journal cannot be written, and then nothing is changed.
      jid = this.d.journal.begin({
        source: e.source,
        what: t('drift.journal.what', { what: e.what }),
        target: e.target,
        before: e.before,
        after: e.after,
        reversible: e.reversible,
        persistent: true,
        ...(e.ref ? { ref: e.ref } : {}),
        note: t('drift.journal.note', { now: before.now ?? t('drift.journal.unknown') })
      })
    } catch (err) {
      return { ...base, result: 'failed', error: t('drift.err.journal', { error: msg(err) }) }
    }
    try {
      await applier.reapply(e)
      const after = await this.d.read(e)
      if (after.now !== e.after) throw new Error(t('drift.err.verify', { now: after.now ?? after.problem ?? t('drift.journal.unknown'), want: e.after }))
    } catch (err) {
      this.d.journal.failed(jid, msg(err))
      this.d.log(`drift: re-applying "${e.what}" failed: ${msg(err)}`)
      return { ...base, result: 'failed', error: msg(err) }
    }
    this.d.journal.applied(jid)
    this.d.journal.settle(e.id, { status: 'restored', settledAt: at, note: t('drift.journal.oldNote', { now: before.now ?? t('drift.journal.unknown') }) })
    this.d.log(`drift: re-applied "${e.what}" (it was ${before.now ?? 'unreadable'})`)
    return { ...base, result: 'reapplied', error: null }
  }

  // ---- the person's choices -------------------------------------------------------------------------------------

  setMode(mode: DriftMode): Promise<DriftSnapshot> {
    return this.queue(async () => {
      this.update((f) => ({ ...f, mode }))
      return this.snapshot()
    })
  }

  /** "Stop tracking this one": the person changed it on purpose. */
  ignore(entryId: string): Promise<DriftSnapshot> {
    return this.queue(async () => {
      const e = this.d.journal.find(entryId)
      if (!e) throw new Error(t('drift.err.notTracked'))
      this.update((f) =>
        f.ignored.some((i) => i.entryId === entryId)
          ? f
          : { ...f, ignored: [...f.ignored, { entryId, what: e.what.slice(0, 400), at: this.d.now().toISOString() }].slice(-DRIFT_IGNORED_MAX), notified: f.notified.filter((n) => n !== entryId) }
      )
      this.d.log(`drift: stopped tracking "${e.what}"`)
      return this.snapshot()
    })
  }

  /** "Track again". The next check reads it. */
  unignore(entryId: string): Promise<DriftSnapshot> {
    return this.queue(async () => {
      this.update((f) => ({ ...f, ignored: f.ignored.filter((i) => i.entryId !== entryId) }))
      return this.snapshot()
    })
  }

  resetBroken(): Promise<DriftSnapshot> {
    return this.queue(async () => {
      this.store.resetBroken()
      return this.snapshot()
    })
  }
}
