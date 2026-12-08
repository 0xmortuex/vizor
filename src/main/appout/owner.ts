/** appout: how History reads and undoes one per-app device line, through the service's own put-back. */
import type { JournalEntry } from '../../shared/restore'
import type { RestoreOwner } from '../restore/service'
import type { AppOutRef } from './service'
import { t } from '../i18n'

export interface AppOutLike {
  isChanged(ref: AppOutRef): boolean
  undoRef(ref: AppOutRef): Promise<void>
}

export function appOutRefOf(e: JournalEntry): AppOutRef {
  const r = e.ref ?? {}
  if (r['kind'] === 'game' && typeof r['id'] === 'string') return { kind: 'game', id: r['id'] }
  if (r['kind'] === 'manual' && typeof r['exe'] === 'string' && (r['flow'] === 'output' || r['flow'] === 'input')) return { kind: 'manual', exe: r['exe'], flow: r['flow'] }
  throw new Error(t('appout.err.noRef'))
}

/** "Now" is what the entry says while the record still holds the change, else what it had before. */
export function appOutOwner(s: AppOutLike): RestoreOwner {
  return {
    source: 'appout',
    current: async (e) => (s.isChanged(appOutRefOf(e)) ? e.after : e.before),
    hasRecord: async (e) => s.isChanged(appOutRefOf(e)),
    undo: async (e) => s.undoRef(appOutRefOf(e))
  }
}
