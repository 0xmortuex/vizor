/** Argument validation for the optimize:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { applyRequestSchema } from '../../shared/optimize'
import type { InvokeMap, OptimizeChannel } from '../../shared/ipc'

const none = z.tuple([])

export const optimizeIpcArgSchemas: { [C in OptimizeChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'optimize:get': none,
  'optimize:plan': none,
  'optimize:apply': z.tuple([applyRequestSchema]),
  'optimize:undo': none,
  'optimize:resetBroken': none
}
