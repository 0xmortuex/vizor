/**
 * corepark: the CPU step of a game profile (core parking, boost mode, energy preference, min/max processor
 * state; AC and DC). The profile engine owns the step's life (journal entry first, the token in
 * game-profiles.json, putting back on exit, on quit and after a crash); this service reads and writes the
 * values and keeps one more record, corepark.json:
 *
 *  - Before any value is written, what it was is saved in corepark.json. The engine only saves its token
 *    after the write returns, so a crash DURING the write would otherwise leave changed values that nothing
 *    knows about. At start-up, a record that no profile step lists is put back (`recoverLeftover`).
 *  - The record is removed when the values are put back. While one is there, no new values are written:
 *    the first record holds the original values and must not be overwritten.
 *
 * Values are written to the plan that is active when the game starts; they are put back on that same plan
 * (by GUID), even when another plan is active by then. DC values are only written on a PC with a battery.
 */
import {
  chosenWrites,
  COREPARK_FILE_VERSION,
  coreParkFileSchema,
  cpuCode,
  CPU_SETTING_KEYS,
  CPU_SETTINGS,
  createDefaultCoreParkFile,
  type CoreParkFile,
  type CoreParkState,
  type CpuChange,
  type CpuSettingRow,
  type CpuToken,
  type CpuWrite,
  type ProfileCpu
} from '../../shared/corepark'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { parseProcessorQuery, refuseValue, settingOf, type ParsedProcessorQuery } from './powercfg'
import { t } from '../i18n'

export const COREPARK_SPEC: VersionedFileSpec<CoreParkFile> = {
  label: 'corepark.json',
  version: COREPARK_FILE_VERSION,
  schema: coreParkFileSchema,
  migrations: {},
  createDefault: createDefaultCoreParkFile
}

/** How the service reaches Windows. Tests and safe mode pass a fake. */
export interface CoreParkOps {
  /** `powercfg /qh SCHEME_CURRENT SUB_PROCESSOR`. */
  readActive(): Promise<string>
  /** `powercfg /qh <scheme> SUB_PROCESSOR`. */
  readScheme(scheme: string): Promise<string>
  /** Write the values to the plan and re-apply the plan in use (the admin helper's `corepark.set`). Raises on failure. */
  write(scheme: string, values: readonly CpuWrite[]): Promise<void>
  /** The PC has a battery (a laptop). */
  hasBattery(): Promise<boolean>
}

export interface CoreParkDeps {
  filePath: string
  ops: CoreParkOps
  safeMode: boolean
  now: () => Date
  log: (line: string) => void
  /** A game profile lists a CPU step that is on (the profile engine puts that one back, not `recoverLeftover`). */
  stepListed: () => boolean
}

/** What the profile engine asks before the step: the same shape as its StepPlan. */
export interface CpuPlan {
  already: boolean
  before: string
  after: string
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class CoreParkService {
  private readonly store: VersionedStore<CoreParkFile>
  private batteryRead: Promise<boolean> | null = null

  constructor(private readonly d: CoreParkDeps) {
    this.store = VersionedStore.open(d.filePath, COREPARK_SPEC)
  }

  get loadError(): string | null {
    return this.store.loadError
  }

  /** Read once per run: a PC does not gain or lose its battery while Vizor runs. A failed read is tried again next time. */
  battery(): Promise<boolean> {
    if (!this.batteryRead) {
      this.batteryRead = this.d.ops.hasBattery()
      this.batteryRead.catch(() => {
        this.batteryRead = null
      })
    }
    return this.batteryRead
  }

  private async readActive(): Promise<ParsedProcessorQuery> {
    return parseProcessorQuery(await this.d.ops.readActive())
  }

  // ---- the page ------------------------------------------------------------------------------------------

  async state(): Promise<CoreParkState> {
    const rec = this.store.get().applied
    const base = {
      leftover: rec ? { gameName: rec.gameName, at: rec.at, code: cpuCode(rec.token.changes.map((c) => ({ key: c.key, side: c.side, value: c.before }))) } : null,
      safeMode: this.d.safeMode
    }
    // Both are read; a failure is shown on the page with the reason, never hidden.
    let battery = false
    const problems: string[] = []
    try {
      battery = await this.battery()
    } catch (err) {
      problems.push(t('corepark.err.battery', { error: msg(err) }))
    }
    try {
      const q = await this.readActive()
      const rows: CpuSettingRow[] = CPU_SETTING_KEYS.map((key) => {
        const s = settingOf(q, key)
        return { key, alias: CPU_SETTINGS[key].alias, guid: CPU_SETTINGS[key].guid, ac: s?.ac ?? null, dc: s?.dc ?? null, min: s?.min ?? null, max: s?.max ?? null, options: s?.options ?? [] }
      })
      return { battery, scheme: q.scheme, rows, problem: problems.length > 0 ? problems.join(' ') : null, ...base }
    } catch (err) {
      problems.push(t('corepark.err.read', { error: msg(err) }))
      return { battery, scheme: null, rows: [], problem: problems.join(' '), ...base }
    }
  }

  // ---- the profile step ------------------------------------------------------------------------------------

  /** The values to write on this PC and what they are now. Raises when a value cannot be written here. */
  private async changesFor(c: ProfileCpu): Promise<{ scheme: string; changes: CpuChange[] }> {
    const [q, battery] = await Promise.all([this.readActive(), this.battery()])
    const changes: CpuChange[] = []
    for (const w of chosenWrites(c, battery)) {
      const why = refuseValue(q, w)
      const alias = CPU_SETTINGS[w.key].alias
      if (why === 'missing') throw new Error(t('corepark.err.missing', { setting: alias }))
      if (why === 'range') throw new Error(t('corepark.err.range', { setting: alias, value: w.value }))
      const before = w.side === 'ac' ? (settingOf(q, w.key)?.ac as number) : (settingOf(q, w.key)?.dc as number)
      // A value Vizor could not write back is not changed at all.
      if (before > 100) throw new Error(t('corepark.err.oddBefore', { setting: alias, value: before }))
      changes.push({ key: w.key, side: w.side, before, after: w.value })
    }
    return { scheme: q.scheme.guid, changes }
  }

  async plan(c: ProfileCpu): Promise<CpuPlan> {
    const { changes } = await this.changesFor(c)
    return {
      already: changes.every((x) => x.before === x.after),
      before: cpuCode(changes.map((x) => ({ key: x.key, side: x.side, value: x.before }))),
      after: cpuCode(changes.map((x) => ({ key: x.key, side: x.side, value: x.after })))
    }
  }

  /** Write the values. The record is saved first; a failed write is undone before the error is raised. */
  async apply(c: ProfileCpu, gameName: string): Promise<CpuToken> {
    if (this.store.loadError) throw new Error(t('corepark.err.broken', { error: this.store.loadError }))
    if (this.store.get().applied) throw new Error(t('corepark.err.leftoverOn', { game: this.store.get().applied?.gameName ?? '' }))
    const { scheme, changes } = await this.changesFor(c)
    if (changes.length === 0) throw new Error(t('corepark.err.nothing'))
    const token: CpuToken = { scheme, changes }
    const toWrite = changes.filter((x) => x.before !== x.after).map((x) => ({ key: x.key, side: x.side, value: x.after }))
    // Already as wanted by now: nothing is written and nothing needs a record (undo writes nothing either).
    if (toWrite.length === 0) return token
    this.store.update((f) => ({ ...f, applied: { token, gameName: gameName.slice(0, 80), at: this.d.now().toISOString() } }))
    try {
      await this.d.ops.write(scheme, toWrite)
    } catch (err) {
      const back = changes.filter((x) => x.before !== x.after).map((x) => ({ key: x.key, side: x.side, value: x.before }))
      try {
        await this.d.ops.write(scheme, back)
      } catch (err2) {
        // The record stays: the next start (or "Put back now") tries again.
        this.d.log(`corepark: write failed (${msg(err)}) and putting the values back failed too: ${msg(err2)}`)
        throw new Error(t('corepark.err.writeAndBack', { error: msg(err), back: msg(err2) }), { cause: err2 })
      }
      this.store.update((f) => ({ ...f, applied: null }))
      throw err
    }
    this.d.log(`corepark: ${gameName}: ${scheme} ${cpuCode(toWrite)}`)
    return token
  }

  /** Put the values before back on the plan they were written to. The record goes once that worked. */
  async undo(token: CpuToken): Promise<string | null> {
    const back = token.changes.filter((x) => x.before !== x.after).map((x) => ({ key: x.key, side: x.side, value: x.before }))
    if (back.length > 0) await this.d.ops.write(token.scheme, back)
    if (!this.store.loadError && this.store.get().applied) this.store.update((f) => ({ ...f, applied: null }))
    this.d.log(`corepark: put back ${token.scheme} ${cpuCode(back)}`)
    return null
  }

  /** The values now of the settings in the token, as the same code the journal kept. */
  async current(token: CpuToken): Promise<string> {
    const q = parseProcessorQuery(await this.d.ops.readScheme(token.scheme))
    return cpuCode(
      token.changes.map((x) => {
        const s = settingOf(q, x.key)
        if (!s) throw new Error(t('corepark.err.missing', { setting: CPU_SETTINGS[x.key].alias }))
        return { key: x.key, side: x.side, value: x.side === 'ac' ? s.ac : s.dc }
      })
    )
  }

  // ---- after a crash ---------------------------------------------------------------------------------------

  /**
   * Start-up (after the profile engine put back its steps) and Debug's "Put back now": a record no profile
   * step lists is put back. Returns a note, or null when there was nothing to do. Raises when it fails.
   */
  async recoverLeftover(): Promise<string | null> {
    if (this.store.loadError) return null
    const rec = this.store.get().applied
    if (!rec || this.d.stepListed()) return null
    await this.undo(rec.token)
    return t('corepark.recovered', { game: rec.gameName })
  }

  resetBroken(): void {
    this.store.resetBroken()
  }
}
