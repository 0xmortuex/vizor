/** The drift:* IPC channels: argument validation (merged into ipcArgSchemas) and the thin handlers. */
import { z } from 'zod'
import type { DriftChannel, InvokeMap } from '../../shared/ipc'
import { DRIFT_MODES } from '../../shared/drift'
import type { DriftService } from './service'

const none = z.tuple([])
const entryId = z.string().min(1).max(80)

export const driftIpcArgSchemas: { [C in DriftChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'drift:get': none,
  'drift:check': none,
  'drift:reapply': z.tuple([z.array(entryId).min(1).max(500)]),
  'drift:ignore': z.tuple([entryId]),
  'drift:unignore': z.tuple([entryId]),
  'drift:setMode': z.tuple([z.enum(DRIFT_MODES)]),
  'drift:resetBroken': none
}

export type DriftHandlers = {
  [C in DriftChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createDriftHandlers(service: DriftService): DriftHandlers {
  return {
    'drift:get': () => service.snapshot(),
    'drift:check': () => service.check('manual'),
    'drift:reapply': (ids) => service.reapply(ids),
    'drift:ignore': (id) => service.ignore(id),
    'drift:unignore': (id) => service.unignore(id),
    'drift:setMode': (mode) => service.setMode(mode),
    'drift:resetBroken': () => service.resetBroken()
  }
}
