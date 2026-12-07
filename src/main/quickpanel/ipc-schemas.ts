/** Argument validation for the quickpanel:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { acceleratorSchema } from '../../shared/schemas'
import { qpPatchSchema } from '../../shared/quickpanel'
import type { InvokeMap, QpChannel } from '../../shared/ipc'

const none = z.tuple([])

export const qpIpcArgSchemas: { [C in QpChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'quickpanel:get': none,
  'quickpanel:set': z.tuple([qpPatchSchema]),
  'quickpanel:setHotkey': z.tuple([acceleratorSchema.nullable()]),
  'quickpanel:open': z.tuple([z.boolean()]),
  'quickpanel:resetBroken': none
}
