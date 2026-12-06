/** Argument validation for the netfix:* IPC channel (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { netfixTargetSchema } from '../../shared/netfix'
import type { InvokeMap, NetfixChannel } from '../../shared/ipc'

export const netfixIpcArgSchemas: { [C in NetfixChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'netfix:check': z.tuple([netfixTargetSchema])
}
