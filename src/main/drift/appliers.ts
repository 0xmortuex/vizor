/**
 * drift: one small adapter per feature, mapping a journal line to the feature's own re-apply method. Nothing
 * here writes a value itself: each adapter calls the service that made the change the first time (and its
 * admin helper path). The feature types are narrow interfaces, so tests pass fakes and the real classes fit.
 */
import { stepSpecSchema, type StepSpec } from '../../shared/boost2'
import type { JournalEntry } from '../../shared/restore'
import type { DriftApplier } from './service'
import { t } from '../i18n'

function refOf(e: JournalEntry): Record<string, unknown> {
  if (!e.ref) throw new Error(t('doctor.restoreMain.noRef'))
  return e.ref
}

export interface DriftFeatures {
  startup: { reapplyChange(changeId: string): Promise<void> }
  dns: { reapplyDns(interfaceIndex: number, after: string): Promise<void> }
  usbpower: { reapplyFor(e: JournalEntry): Promise<void> }
  msimode: { reapplyFor(e: JournalEntry): Promise<void> }
  schedab: { reapplyFor(e: JournalEntry): Promise<void>; busyReason(): string | null }
  nvprofile: { reapplyFor(e: JournalEntry): Promise<void> }
  boost2: { reapplyItem(seq: number, spec: StepSpec): Promise<void> }
}

export function driftAppliers(f: DriftFeatures): DriftApplier[] {
  return [
    {
      source: 'startup',
      reapply: async (e) => {
        const id = refOf(e)['changeId']
        if (typeof id !== 'string') throw new Error(t('doctor.restoreMain.noChange'))
        await f.startup.reapplyChange(id)
      }
    },
    {
      source: 'dns',
      reapply: async (e) => {
        const i = refOf(e)['interfaceIndex']
        if (typeof i !== 'number' || !Number.isInteger(i)) throw new Error(t('doctor.restoreMain.noAdapter'))
        await f.dns.reapplyDns(i, e.after)
      }
    },
    { source: 'usbpower', reapply: (e) => f.usbpower.reapplyFor(e) },
    { source: 'msimode', reapply: (e) => f.msimode.reapplyFor(e) },
    { source: 'schedab', busy: () => f.schedab.busyReason(), reapply: (e) => f.schedab.reapplyFor(e) },
    { source: 'nvprofile', reapply: (e) => f.nvprofile.reapplyFor(e) },
    {
      source: 'boost2',
      reapply: async (e) => {
        const r = refOf(e)
        const seq = r['seq']
        if (typeof seq !== 'number' || !Number.isInteger(seq)) throw new Error(t('doctor.restoreMain.noStep'))
        await f.boost2.reapplyItem(seq, stepSpecSchema.parse(r['spec']))
      }
    }
  ]
}
