/** Argument validation for the startopts:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, StartOptsChannel } from '../../shared/ipc'
import { startOptsPatchSchema } from '../../shared/startopts'

const none = z.tuple([])

export const startOptsIpcArgSchemas: { [C in StartOptsChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'startopts:get': none,
  'startopts:update': z.tuple([startOptsPatchSchema]),
  'startopts:resetBroken': none
}
