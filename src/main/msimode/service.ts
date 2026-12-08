/**
 * msimode: the MSI mode viewer and switcher (Doctor page, Advanced). Keeps msimode.json (every change Vizor made,
 * with the exact original value, and the last restore point) and msimode-undo.reg next to it.
 *
 * A switch only happens through `apply(planId)`, for a plan the page showed (made by `plan` from a fresh read):
 *   1. read the value again; it must still be what the plan showed;
 *   2. make a Windows restore point through the admin helper (or use one from the last 24 hours); if there is
 *      none, nothing is changed;
 *   3. write the change journal entry, then the record (state "applying"), then the undo file;
 *   4. ask the helper to write the value, and check what it read back.
 * Undo writes the exact original value back (or deletes the value when there was none) and reads it back.
 * Windows reads the value at start-up, so the page says a restart is needed after either.
 *
 * Every change runs through one queue.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  acceptRestorePoint,
  appendChange,
  buildRows,
  buildUndoRegFile,
  createDefaultMsiModeFile,
  isInEffect,
  isPciInstanceId,
  msiKeyPath,
  MSI_VALUE_NAME,
  MSIMODE_FILE_VERSION,
  msiModeFileSchema,
  planFor,
  restartNeeded,
  sameInstanceId,
  sameValue,
  writeFor,
  type MsiApplyResult,
  type MsiChange,
  type MsiModeFile,
  type MsiPlan,
  type MsiRow,
  type MsiSnapshot,
  type MsiValue
} from '../../shared/msimode'
import type { JournalEntry } from '../../shared/restore'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { MsiBackend } from './registry'
import { t } from '../i18n'

export const MSIMODE_SPEC: VersionedFileSpec<MsiModeFile> = {
  label: 'msimode.json',
  version: MSIMODE_FILE_VERSION,
  schema: msiModeFileSchema,
  migrations: {},
  createDefault: createDefaultMsiModeFile
}

export interface MsiModeDeps {
  filePath: string
  /** Where the undo .reg file is written (next to the data). */
  regFilePath: string
  safeMode: boolean
  backend: MsiBackend
  recorder: ChangeRecorder
  now: () => Date
  /** When Windows last started (now minus the uptime). */
  bootAt: () => Date
  newId: () => string
  log: (line: string) => void
  changed?: () => void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The value in words, the same way for the journal's before / after and the History tab's "now". */
export function msiValueText(v: MsiValue): string {
  if (v.kind === 'absent') return t('msimode.value.absent')
  if (v.kind === 'other') return t('msimode.value.other')
  return v.value === 0 ? t('msimode.value.zero') : t('msimode.value.on', { n: v.value ?? 0 })
}

/** The journal target of one device: the full path of the value. */
export function journalTarget(instanceId: string): string {
  return `${msiKeyPath(instanceId)}\\${MSI_VALUE_NAME}`
}

export class MsiModeService {
  private readonly store: VersionedStore<MsiModeFile>
  private chain: Promise<unknown> = Promise.resolve()
  private pending: MsiPlan | null = null

  constructor(private readonly d: MsiModeDeps) {
    this.store = VersionedStore.open(d.filePath, MSIMODE_SPEC)
    if (this.store.loadError) d.log(`msimode: ${this.store.loadError}`)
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

  private inEffectFor(instanceId: string): MsiChange | null {
    const list = this.store.get().changes
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i] as MsiChange
      if (sameInstanceId(c.instanceId, instanceId) && isInEffect(c)) return c
    }
    return null
  }

  private patchChange(id: string, patch: Partial<MsiChange>): MsiChange {
    let out: MsiChange | null = null
    this.store.update((f) => ({
      ...f,
      changes: f.changes.map((c) => {
        if (c.id !== id) return c
        out = { ...c, ...patch }
        return out
      })
    }))
    if (out === null) throw new Error(t('msimode.err.changeGone'))
    return out
  }

  /**
   * Write the undo file for every change still in effect (or remove it when there is none). Written to a
   * temporary file first, then renamed. UTF-16 LE with a byte order mark, as regedit expects. Raises on failure.
   */
  private writeRegFile(): void {
    const text = buildUndoRegFile(this.store.get().changes, this.d.now().toISOString())
    const file = this.d.regFilePath
    if (text === null) {
      fs.rmSync(file, { force: true })
      return
    }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]))
    fs.renameSync(tmp, file)
  }

  /** A record left "applying" by a crash: settle it from what the registry says now. */
  private async settleApplying(): Promise<void> {
    for (const c of this.store.get().changes.filter((x) => x.state === 'applying')) {
      const now = (await this.d.backend.readOne(c.instanceId)).value
      if (sameValue(now, c.before)) this.patchChange(c.id, { state: 'failed', note: t('msimode.note.neverApplied') })
      else this.patchChange(c.id, { state: 'applied', note: t('msimode.note.settledApplied') })
      this.writeRegFile()
    }
  }

  // ---- reading ---------------------------------------------------------------------------------------------

  async snapshot(): Promise<MsiSnapshot> {
    let rows: MsiRow[] = []
    let readError: string | null = null
    try {
      if (!this.store.loadError) await this.settleApplying()
      const devices = await this.d.backend.list()
      rows = buildRows(devices, (id) => this.inEffectFor(id)?.id ?? null)
    } catch (err) {
      readError = msg(err)
      this.d.log(`msimode: reading the devices failed: ${readError}`)
    }
    const f = this.store.get()
    return {
      rows,
      readError,
      changes: [...f.changes].reverse(),
      restartRequired: restartNeeded(f.changes, this.d.bootAt()),
      regFile: { path: this.d.regFilePath, exists: fs.existsSync(this.d.regFilePath) },
      lastRestorePoint: f.lastRestorePoint,
      loadError: this.store.loadError,
      safeMode: this.d.safeMode
    }
  }

  // ---- a plan ----------------------------------------------------------------------------------------------

  /** Read the device now and say exactly what one switch would change. Changes nothing. Only the newest plan can be applied. */
  plan(instanceId: string, enable: boolean): Promise<MsiPlan> {
    return this.queue(async () => {
      if (!isPciInstanceId(instanceId)) throw new Error(t('msimode.err.notPci'))
      if (this.store.loadError) throw new Error(t('msimode.err.broken', { error: this.store.loadError }))
      const rows = buildRows(await this.d.backend.list(), (id) => this.inEffectFor(id)?.id ?? null)
      const row = rows.find((r) => sameInstanceId(r.instanceId, instanceId))
      if (!row) throw new Error(t('msimode.err.notListed'))
      if (row.offer === null) throw new Error(t(`msimode.block.${row.block ?? 'no-driver-key'}`))
      if ((row.offer === 'on') !== enable) throw new Error(t(enable ? 'msimode.err.alreadyMsi' : 'msimode.err.alreadyLine'))
      const p = planFor(row, enable, this.d.newId())
      this.pending = p
      return p
    })
  }

  // ---- apply ---------------------------------------------------------------------------------------------------

  apply(planId: string): Promise<MsiApplyResult> {
    return this.queue(async () => {
      const p = this.pending
      if (!p || p.id !== planId) throw new Error(t('msimode.err.planGone'))
      if (this.store.loadError) throw new Error(t('msimode.err.broken', { error: this.store.loadError }))
      this.pending = null
      if (this.inEffectFor(p.instanceId)) throw new Error(t('msimode.block.in-effect'))
      // 1. still as the plan showed
      const now = await this.d.backend.readOne(p.instanceId)
      if (!now.keyExists) throw new Error(t('msimode.block.no-driver-key'))
      if (!sameValue(now.value, p.before)) throw new Error(t('msimode.err.changedSince', { now: msiValueText(now.value), before: msiValueText(p.before) }))
      // 2. a restore point; without one nothing is changed
      let rp: { created: boolean; at: string; description: string }
      try {
        rp = acceptRestorePoint(await this.d.backend.restorePoint(), this.d.now())
      } catch (err) {
        this.d.log(`msimode: no restore point, nothing changed: ${msg(err)}`)
        throw new Error(t('msimode.err.restorePoint', { error: msg(err).replace(/^msimode: no-restore-point:? ?/, '') || t('msimode.err.restorePointNone') }), { cause: err })
      }
      this.store.update((f) => ({ ...f, lastRestorePoint: { ...rp, checkedAt: this.d.now().toISOString() } }))
      // 3. journal (raises when it cannot be written: then nothing is changed), record, undo file
      const changeId = this.d.newId()
      const journalId = this.d.recorder.begin({
        source: 'msimode',
        what: t(p.enable ? 'msimode.journal.on' : 'msimode.journal.off', { name: p.name }),
        target: journalTarget(p.instanceId),
        before: msiValueText(p.before),
        after: msiValueText(p.after),
        reversible: 'yes',
        persistent: true,
        ref: { changeId, instanceId: p.instanceId }
      })
      const change: MsiChange = {
        id: changeId,
        instanceId: p.instanceId,
        name: p.name.slice(0, 300),
        kind: p.kind,
        enable: p.enable,
        before: p.before,
        after: p.after,
        journalId,
        appliedAt: this.d.now().toISOString(),
        undoneAt: null,
        state: 'applying'
      }
      try {
        this.store.update((f) => ({ ...f, changes: appendChange(f.changes, change) }))
        this.writeRegFile()
      } catch (err) {
        this.d.recorder.failed(journalId, msg(err))
        this.store.update((f) => ({ ...f, changes: f.changes.filter((c) => c.id !== changeId) }))
        throw new Error(t('msimode.err.regFile', { error: msg(err) }), { cause: err })
      }
      // 4. the change itself
      try {
        const r = await this.d.backend.set(p.instanceId, writeFor(p.after))
        if (!sameValue(r.after, p.after)) throw new Error(t('msimode.err.verify', { now: msiValueText(r.after) }))
        const done = this.patchChange(changeId, { state: 'applied', before: r.before })
        this.d.recorder.applied(journalId, t('msimode.journal.restart'))
        this.writeRegFile()
        this.d.log(`msimode: ${p.instanceId}: ${MSI_VALUE_NAME} ${JSON.stringify(r.before)} -> ${JSON.stringify(r.after)} (restore point ${rp.created ? 'made' : 'reused'} ${rp.at})`)
        this.d.changed?.()
        return { change: done, snapshot: await this.snapshot() }
      } catch (err) {
        this.d.recorder.failed(journalId, msg(err))
        this.d.log(`msimode: ${p.instanceId}: the change failed: ${msg(err)}`)
        // Keep the record in effect only when something did change, so Undo (and the undo file) can put it back.
        let after: MsiValue | null = null
        try {
          after = (await this.d.backend.readOne(p.instanceId)).value
        } catch (readErr) {
          this.d.log(`msimode: reading the value after the failure failed too: ${msg(readErr)}`)
        }
        if (after !== null && sameValue(after, p.before)) this.patchChange(changeId, { state: 'failed', note: msg(err).slice(0, 600) })
        else this.patchChange(changeId, { state: 'applied', note: msg(err).slice(0, 600) })
        this.writeRegFile()
        this.d.changed?.()
        throw new Error(t('msimode.err.apply', { name: p.name, error: msg(err) }), { cause: err })
      }
    })
  }

  // ---- undo -------------------------------------------------------------------------------------------------------

  private async undoOnce(c: MsiChange): Promise<void> {
    if (!isInEffect(c)) throw new Error(t('msimode.err.alreadyUndone'))
    const target = journalTarget(c.instanceId)
    try {
      const now = await this.d.backend.readOne(c.instanceId)
      if (now.keyExists && sameValue(now.value, c.before)) {
        this.patchChange(c.id, { state: 'undone', undoneAt: this.d.now().toISOString(), note: t('msimode.note.alreadyBack') })
      } else {
        const r = await this.d.backend.set(c.instanceId, writeFor(c.before))
        if (!sameValue(r.after, c.before)) throw new Error(t('msimode.err.verifyBack', { now: msiValueText(r.after), before: msiValueText(c.before) }))
        this.patchChange(c.id, { state: 'undone', undoneAt: this.d.now().toISOString() })
      }
    } catch (err) {
      this.patchChange(c.id, { state: 'undo-failed', note: msg(err).slice(0, 600) })
      this.d.recorder.reverted('msimode', target, { ok: false, error: msg(err) })
      this.writeRegFile()
      this.d.log(`msimode: ${c.instanceId}: undo failed: ${msg(err)}`)
      this.d.changed?.()
      throw new Error(t('msimode.err.undo', { name: c.name, error: msg(err) }), { cause: err })
    }
    this.d.recorder.reverted('msimode', target, { ok: true, note: t('msimode.journal.restart') })
    this.writeRegFile()
    this.d.log(`msimode: ${c.instanceId}: ${MSI_VALUE_NAME} put back to ${JSON.stringify(c.before)}`)
    this.d.changed?.()
  }

  private findChange(id: string): MsiChange {
    const c = this.store.get().changes.find((x) => x.id === id)
    if (!c) throw new Error(t('msimode.err.changeGone'))
    return c
  }

  /** The Undo button: put the exact original value back (or delete it when it did not exist). */
  undo(changeId: string): Promise<MsiSnapshot> {
    return this.queue(async () => {
      if (this.store.loadError) throw new Error(t('msimode.err.broken', { error: this.store.loadError }))
      await this.undoOnce(this.findChange(changeId))
      return this.snapshot()
    })
  }

  resetBroken(): Promise<MsiSnapshot> {
    return this.queue(async () => {
      this.store.resetBroken()
      this.d.changed?.()
      return this.snapshot()
    })
  }

  // ---- Doctor > History -------------------------------------------------------------------------------------------

  private changeOf(e: JournalEntry): MsiChange | null {
    const id = e.ref?.['changeId']
    if (typeof id !== 'string') throw new Error(t('doctor.restoreMain.noRef'))
    return this.store.get().changes.find((c) => c.id === id) ?? null
  }

  // drift: begin
  /** drift: write the MSI value of a change still in effect again (Windows or a driver update put it back), then read it back. */
  reapplyFor(e: JournalEntry): Promise<void> {
    return this.queue(async () => {
      if (this.store.loadError) throw new Error(t('msimode.err.broken', { error: this.store.loadError }))
      const c = this.changeOf(e)
      if (!c || !isInEffect(c)) throw new Error(t('msimode.err.changeGone'))
      const r = await this.d.backend.set(c.instanceId, writeFor(c.after))
      if (!sameValue(r.after, c.after)) throw new Error(t('msimode.err.verify', { now: msiValueText(r.after) }))
      this.writeRegFile()
      this.d.log(`msimode: ${c.instanceId}: ${MSI_VALUE_NAME} ${JSON.stringify(r.before)} -> ${JSON.stringify(r.after)} again (drift)`)
      this.d.changed?.()
    })
  }
  // drift: end

  owner(): RestoreOwner {
    return {
      source: 'msimode',
      current: async (e) => {
        const id = e.ref?.['instanceId']
        if (typeof id !== 'string') throw new Error(t('doctor.restoreMain.noRef'))
        const now = await this.d.backend.readOne(id)
        return now.keyExists ? msiValueText(now.value) : null
      },
      hasRecord: async (e) => {
        const c = this.changeOf(e)
        return c !== null && isInEffect(c)
      },
      undo: (e) =>
        this.queue(async () => {
          const c = this.changeOf(e)
          if (!c) throw new Error(t('msimode.err.changeGone'))
          await this.undoOnce(c)
        })
    }
  }
}
