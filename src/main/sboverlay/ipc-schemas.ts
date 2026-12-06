/** Argument validation for the sboverlay:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { acceleratorSchema } from '../../shared/schemas'
import { sboPatchSchema } from '../../shared/sboverlay'
import type { InvokeMap, SboChannel } from '../../shared/ipc'

const none = z.tuple([])

export const sboIpcArgSchemas: { [C in SboChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'sboverlay:get': none,
  'sboverlay:set': z.tuple([sboPatchSchema]),
  'sboverlay:setHotkey': z.tuple([acceleratorSchema.nullable()]),
  'sboverlay:preview': none,
  'sboverlay:resetBroken': none
}
