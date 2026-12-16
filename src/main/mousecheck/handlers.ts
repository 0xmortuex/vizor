/** The mousecheck:* IPC handlers and their argument validation (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, MouseCheckChannel } from '../../shared/ipc'
import { mouseRateSchema } from '../../shared/mousecheck'
import type { MouseCheckService } from './service'

export type MouseCheckHandlers = {
  [C in MouseCheckChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createMouseCheckHandlers(s: MouseCheckService): MouseCheckHandlers {
  return {
    'mousecheck:get': () => s.state(),
    'mousecheck:save': (rate) => s.save(rate),
    'mousecheck:pads': () => s.pads()
  }
}

const none = z.tuple([])

export const mousecheckIpcArgSchemas: { [C in MouseCheckChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'mousecheck:get': none,
  'mousecheck:save': z.tuple([mouseRateSchema]),
  'mousecheck:pads': none
}
