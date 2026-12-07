/** Argument validation for the vexlink:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, VexLinkChannel } from '../../shared/ipc'

const none = z.tuple([])

export const vexLinkIpcArgSchemas: { [C in VexLinkChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'vexlink:get': none,
  'vexlink:setEnabled': z.tuple([z.boolean()]),
  'vexlink:resetBroken': none
}
