/** Argument validation for the oldapp:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, OldappChannel } from '../../shared/ipc'

const none = z.tuple([])

export const oldappIpcArgSchemas: { [C in OldappChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'oldapp:get': none,
  'oldapp:refresh': none,
  'oldapp:dismiss': z.tuple([z.enum(['version', 'never'])]),
  'oldapp:remove': none,
  'oldapp:resetBroken': none
}
