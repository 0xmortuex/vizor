/** dashwarn: the bypassauto:* IPC handlers and their argument validation (merged by ipc-validation.ts). */
import { z } from 'zod'
import { bypassAutoPatchSchema } from '../../shared/bypass-auto'
import type { BypassAutoChannel, InvokeMap } from '../../shared/ipc'
import type { BypassAutoService } from './service'

const none = z.tuple([])

export const bypassAutoIpcArgSchemas: { [C in BypassAutoChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'bypassauto:get': none,
  'bypassauto:update': z.tuple([bypassAutoPatchSchema]),
  'bypassauto:resetBroken': none
}

export type BypassAutoHandlers = {
  [C in BypassAutoChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createBypassAutoHandlers(svc: BypassAutoService): BypassAutoHandlers {
  return {
    'bypassauto:get': () => svc.refresh(),
    'bypassauto:update': (patch) => svc.update(patch),
    'bypassauto:resetBroken': () => svc.resetBroken()
  }
}
