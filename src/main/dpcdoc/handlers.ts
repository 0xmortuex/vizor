/** dpcdoc: the dpcdoc:* IPC handlers and their argument schemas (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { dpcFocusSchema, dpcSecondsSchema } from '../../shared/dpcdoc'
import type { DpcDocChannel, InvokeMap } from '../../shared/ipc'
import type { DpcDocService } from './service'

export type DpcDocHandlers = {
  [C in DpcDocChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createDpcDocHandlers(service: DpcDocService): DpcDocHandlers {
  return {
    'dpcdoc:get': () => service.snapshot(),
    'dpcdoc:start': (focus, seconds) => service.start(focus, seconds),
    'dpcdoc:cancel': () => service.cancel(),
    'dpcdoc:clear': () => service.clear()
  }
}

export const dpcDocIpcArgSchemas: { [C in DpcDocChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'dpcdoc:get': z.tuple([]),
  'dpcdoc:start': z.tuple([dpcFocusSchema, dpcSecondsSchema]),
  'dpcdoc:cancel': z.tuple([]),
  'dpcdoc:clear': z.tuple([])
}
