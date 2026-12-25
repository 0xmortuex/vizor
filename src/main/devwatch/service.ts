/**
 * The audio device watcher: reads USB removals from the Windows event log once a minute, counts them per
 * audio device and day (devwatch.json), and on the person's click turns off "allow the computer to turn off
 * this device to save power" for that device through the admin helper, recording every change in the change
 * journal first so it can be undone (here, or from Doctor > History).
 *
 * Nothing is changed on the PC without `applyFix`, and `applyFix` only takes the id of a plan the page
 * showed (made by `planFix` from a fresh read).
 */
import {
  applyRemovals,
  BACKFILL_DAYS,
  buildRows,
  DEVWATCH_FILE_VERSION,
  devWatchFileSchema,
  DROP_THRESHOLD,
  emptyDevWatchFile,
  isFixInEffect,
  isTargetInEffect,
  localDayKey,
  normalizeInstanceId,
  type ApplyFixResult,
  type DevWatchFile,
  type DevWatchSnapshot,
  type FixTarget,
  type UsbPowerFix,
  type UsbPowerPlan
} from '../../shared/devwatch'
import type { DoctorCheck } from '../../shared/doctor'
import type { JournalEntry } from '../../shared/restore'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import type { RemovalSource } from './events'
import { classifierFrom, type MediaDevice } from './media'
import type { UsbPowerBackend } from './usb-power'
import { t } from '../i18n'

export const DEVWATCH_SPEC: VersionedFileSpec<DevWatchFile> = {
  label: 'devwatch.json',
  version: DEVWATCH_FILE_VERSION,
  schema: devWatchFileSchema,
  migrations: {},
  createDefault: emptyDevWatchFile
}

export const POLL_MS = 60_000

export interface DevWatchDeps {
  filePath: string
  safeMode: boolean
  now: () => Date
  removals: RemovalSource
  /** The USB sound parts present now (read only when there are new removals to sort). */
  media: () => Promise<MediaDevice[]>
  power: UsbPowerBackend
  /** The change journal: written BEFORE a setting is changed. */
  recorder: ChangeRecorder
  newId: () => string
  log: (line: string) => void
  /** New disconnects of an audio device were read from the log. */
  audioRemoved?: () => void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class DevWatchService {
  private readonly store: VersionedStore<DevWatchFile>
  private pollError: string | null = null
  private lastPollAt: string | null = null
  private polling: Promise<void> | null = null
  private timer: NodeJS.Timeout | null = null
  private plan: UsbPowerPlan | null = null
  private busy = false

  constructor(private readonly d: DevWatchDeps) {
    this.store = VersionedStore.open(d.filePath, DEVWATCH_SPEC)
    if (this.store.loadError) d.log(`devwatch: ${this.store.loadError}`)
  }

  // ---- reading the log -----------------------------------------------------------------------------

  /** First read now, then once a minute. The timer does not keep the app alive. */
  start(intervalMs = POLL_MS): void {
    if (this.timer) return
    void this.poll()
    this.timer = setInterval(() => void this.poll(), intervalMs)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Read new removals. Never rejects: a failure is kept as `pollError` (shown on the page and in Doctor) and logged. */
  poll(): Promise<void> {
    if (!this.polling) {
      this.polling = this.pollOnce()
        .then(
          () => {
            this.pollError = null
          },
          (err: unknown) => {
            const text = msg(err)
            if (text !== this.pollError) this.d.log(`devwatch: reading the device log failed: ${text}`)
            this.pollError = text
          }
        )
        .finally(() => {
          this.lastPollAt = this.d.now().toISOString()
          this.polling = null
        })
    }
    return this.polling
  }

  private async pollOnce(): Promise<void> {
    if (this.store.loadError) throw new Error(this.store.loadError)
    const now = this.d.now()
    const file = this.store.get()
    const since = file.bookmark?.at ?? new Date(now.getTime() - BACKFILL_DAYS * 86_400_000).toISOString()
    const removals = await this.d.removals.read(since)
    const usbNew = removals.some((r) => /^USB\\/i.test(r.instanceId))
    // The sound parts are only read when there is something to sort.
    const classify = usbNew ? classifierFrom(await this.d.media()) : () => ({ audio: false, name: null })
    const { file: next, counted } = applyRemovals(file, removals, classify, now)
    if (JSON.stringify(next) !== JSON.stringify(file)) this.store.update(() => next)
    if (counted > 0) {
      this.d.log(`devwatch: ${counted} new audio device disconnect(s) counted`)
      this.d.audioRemoved?.()
    }
  }

  // ---- what the page gets ------------------------------------------------------------------------------

  snapshot(): DevWatchSnapshot {
    const now = this.d.now()
    const file = this.store.get()
    const devices = buildRows(file, now, DROP_THRESHOLD)
    return {
      safeMode: this.d.safeMode,
      loadError: this.store.loadError,
      pollError: this.pollError,
      lastPollAt: this.lastPollAt,
      threshold: DROP_THRESHOLD,
      today: localDayKey(now),
      devices,
      alerts: devices.filter((r) => r.over),
      events: [...file.events].reverse(),
      fixes: [...file.fixes].reverse()
    }
  }

  async refresh(): Promise<DevWatchSnapshot> {
    await this.poll()
    return this.snapshot()
  }

  resetBroken(): DevWatchSnapshot {
    const aside = this.store.resetBroken()
    this.d.log(`devwatch: the unreadable file was kept as ${aside}; counting starts fresh`)
    return this.snapshot()
  }

  // ---- the fix ---------------------------------------------------------------------------------------------

  private knownDevice(deviceId: string): { instanceId: string; name: string | null } {
    const d = this.store.get().devices[normalizeInstanceId(deviceId)]
    if (!d) throw new Error(t('devwatch.err.unknownDevice'))
    return d
  }

  /** Read what the fix would change, now. Changes nothing. Only the newest plan can be applied. */
  async planFix(deviceId: string): Promise<UsbPowerPlan> {
    const dev = this.knownDevice(deviceId)
    const found = await this.d.power.inspect(dev.instanceId)
    const plan: UsbPowerPlan = {
      id: this.d.newId(),
      device: dev.instanceId,
      deviceName: dev.name ?? found.name,
      nodes: found.nodes,
      changes: found.nodes.filter((n) => n.allowPowerOff)
    }
    this.plan = plan
    return plan
  }

  /** Switch the setting off for every node of the plan, one at a time: journal first, then the helper, then read back. */
  async applyFix(planId: string): Promise<ApplyFixResult> {
    const plan = this.plan
    if (!plan || plan.id !== planId) throw new Error(t('devwatch.err.planGone'))
    if (plan.changes.length === 0) throw new Error(t('devwatch.err.nothingToChange'))
    if (this.store.loadError) throw new Error(this.store.loadError)
    if (this.busy) throw new Error(t('devwatch.err.busy'))
    this.busy = true
    this.plan = null
    try {
      const fix: UsbPowerFix = { id: this.d.newId(), device: plan.device, deviceName: plan.deviceName, appliedAt: this.d.now().toISOString(), targets: [], undoneAt: null }
      const name = plan.deviceName ?? plan.device
      const save = (): void => {
        this.store.update((f) => ({ ...f, fixes: [...f.fixes.filter((x) => x.id !== fix.id), structuredClone(fix)] }))
      }
      for (const node of plan.changes) {
        // Raises when the journal cannot be written: then this node (and the rest) is not changed.
        const journalId = this.d.recorder.begin({
          source: 'usbpower',
          what: t('devwatch.journal.what', { name: node.name ?? node.instanceId, device: name }),
          target: `usbpower ${node.instanceId}`,
          before: t('devwatch.journal.allowed'),
          after: t('devwatch.journal.notAllowed'),
          reversible: 'yes',
          persistent: true,
          ref: { fixId: fix.id, instanceId: node.instanceId }
        })
        const target: FixTarget = { instanceId: node.instanceId, name: node.name, role: node.role, before: true, after: null, journalId, state: 'applied' }
        fix.targets.push(target)
        try {
          save() // on disk before Windows is changed: after a crash in between, Undo is still offered
          await this.d.power.set(node.instanceId, false)
          const after = await this.d.power.read(node.instanceId)
          target.after = after
          if (after !== false) {
            // The helper answered, but reading it back does not show the change: report it, do not go on.
            throw new Error(t('devwatch.err.verifyFailed', { now: after === null ? t('devwatch.err.noSetting') : t('devwatch.journal.allowed') }))
          }
          this.d.recorder.applied(journalId)
        } catch (err) {
          target.state = 'failed'
          target.note = msg(err).slice(0, 600)
          this.d.recorder.failed(journalId, target.note)
          break
        }
      }
      save()
      const verified = fix.targets.length === plan.changes.length && fix.targets.every((x) => x.after === false)
      this.d.log(`devwatch: power saving off for ${name}: ${fix.targets.map((x) => `${x.instanceId} ${x.state}${x.note ? ` (${x.note})` : ''}`).join('; ')}`)
      return { fix, verified, snapshot: this.snapshot() }
    } finally {
      this.busy = false
    }
  }

  private findFix(fixId: string): UsbPowerFix {
    const f = this.store.get().fixes.find((x) => x.id === fixId)
    if (!f) throw new Error(t('devwatch.err.fixGone'))
    return f
  }

  private patchTarget(fixId: string, instanceId: string, change: Partial<FixTarget>): void {
    const key = normalizeInstanceId(instanceId)
    this.store.update((file) => ({
      ...file,
      fixes: file.fixes.map((f) => {
        if (f.id !== fixId) return f
        const targets = f.targets.map((x) => (normalizeInstanceId(x.instanceId) === key ? { ...x, ...change } : x))
        const next = { ...f, targets }
        return isFixInEffect(next) ? next : { ...next, undoneAt: next.undoneAt ?? this.d.now().toISOString() }
      })
    }))
  }

  /** Put one node back to "allowed", then read it back. Raises with the reason when it did not work. */
  private async undoTarget(fix: UsbPowerFix, target: FixTarget): Promise<void> {
    const source = 'usbpower' as const
    const journalTarget = `usbpower ${target.instanceId}`
    try {
      await this.d.power.set(target.instanceId, target.before)
      const now = await this.d.power.read(target.instanceId)
      if (now !== target.before) throw new Error(t('devwatch.err.undoVerifyFailed'))
    } catch (err) {
      this.patchTarget(fix.id, target.instanceId, { state: 'undo-failed', note: msg(err).slice(0, 600) })
      this.d.recorder.reverted(source, journalTarget, { ok: false, error: msg(err) })
      throw err
    }
    this.patchTarget(fix.id, target.instanceId, { state: 'undone' })
    this.d.recorder.reverted(source, journalTarget, { ok: true })
  }

  /** The Undo button: put back every node of one fix that is still off because of it. */
  async undoFix(fixId: string): Promise<DevWatchSnapshot> {
    if (this.busy) throw new Error(t('devwatch.err.busy'))
    this.busy = true
    try {
      const fix = this.findFix(fixId)
      const open = fix.targets.filter(isTargetInEffect)
      if (open.length === 0) throw new Error(t('devwatch.err.alreadyUndone'))
      const problems: string[] = []
      for (const target of open) {
        try {
          await this.undoTarget(fix, target)
        } catch (err) {
          problems.push(`${target.name ?? target.instanceId}: ${msg(err)}`)
        }
      }
      this.d.log(`devwatch: undo of the power-saving change for ${fix.deviceName ?? fix.device}: ${problems.length === 0 ? 'done' : problems.join('; ')}`)
      if (problems.length > 0) throw new Error(t('devwatch.err.undoFailed', { problems: problems.join('; ') }))
      return this.snapshot()
    } finally {
      this.busy = false
    }
  }

  // ---- the change journal -----------------------------------------------------------------------------------

  private targetOf(e: JournalEntry): { fix: UsbPowerFix; target: FixTarget } | null {
    const fixId = e.ref?.['fixId']
    const instanceId = e.ref?.['instanceId']
    if (typeof fixId !== 'string' || typeof instanceId !== 'string') throw new Error(t('doctor.restoreMain.noRef'))
    const fix = this.store.get().fixes.find((f) => f.id === fixId)
    const target = fix?.targets.find((x) => normalizeInstanceId(x.instanceId) === normalizeInstanceId(instanceId))
    return fix && target ? { fix, target } : null
  }

  // drift: begin
  /** drift: switch the power saving of one node off again (Windows turned it back on), then read it back. */
  async reapplyFor(e: JournalEntry): Promise<void> {
    const found = this.targetOf(e)
    if (!found || !isTargetInEffect(found.target)) throw new Error(t('devwatch.err.fixGone'))
    await this.d.power.set(found.target.instanceId, false)
    const after = await this.d.power.read(found.target.instanceId)
    if (after !== false) throw new Error(t('devwatch.err.verifyFailed', { now: after === null ? t('devwatch.err.noSetting') : t('devwatch.journal.allowed') }))
    this.d.log(`devwatch: power saving off again for ${found.target.instanceId}`)
  }
  // drift: end

  /** How Doctor > History reads and undoes one of these changes: through this service. */
  owner(): RestoreOwner {
    return {
      source: 'usbpower',
      current: async (e) => {
        const instanceId = e.ref?.['instanceId']
        if (typeof instanceId !== 'string') throw new Error(t('doctor.restoreMain.noRef'))
        const now = await this.d.power.read(instanceId)
        if (now === null) return null
        return now ? e.before : e.after
      },
      hasRecord: async (e) => {
        const found = this.targetOf(e)
        return found !== null && isTargetInEffect(found.target)
      },
      undo: async (e) => {
        const found = this.targetOf(e)
        if (!found) throw new Error(t('devwatch.err.fixGone'))
        await this.undoTarget(found.fix, found.target)
      }
    }
  }

  // ---- Doctor ---------------------------------------------------------------------------------------------------

  doctorCheck(): DoctorCheck {
    const base = { id: 'usb-drops', group: 'audio' as const, title: t('devwatch.doc.title') }
    if (this.store.loadError) return { ...base, status: 'warn', detail: t('devwatch.doc.loadError', { error: this.store.loadError }), todo: t('devwatch.doc.loadErrorTodo') }
    if (this.pollError) return { ...base, status: 'warn', detail: t('devwatch.doc.pollError', { error: this.pollError }), todo: t('devwatch.doc.pollErrorTodo') }
    const s = this.snapshot()
    const worst = s.alerts[0]
    if (worst) {
      const name = worst.name ?? worst.instanceId
      const fixed = worst.fixInEffect !== null
      return {
        ...base,
        status: 'warn',
        detail: t('devwatch.doc.dropped', { name, count: worst.today }),
        todo: fixed ? t('devwatch.doc.todoFixed') : t('devwatch.doc.todo')
      }
    }
    return { ...base, status: 'pass', detail: t('devwatch.doc.fine', { threshold: s.threshold }), todo: null }
  }
}
