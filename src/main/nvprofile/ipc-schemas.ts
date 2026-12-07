/** nvprofile: argument validation for the nvprofile:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, NvProfileChannel } from '../../shared/ipc'
import { nvChoiceSchema } from '../../shared/nvprofile'
import { idSchema } from '../../shared/schemas'

export const nvProfileIpcArgSchemas: { [C in NvProfileChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'nvprofile:get': z.tuple([idSchema]),
  'nvprofile:set': z.tuple([idSchema, nvChoiceSchema]),
  'nvprofile:undo': z.tuple([idSchema, z.string().min(1).max(80)])
}
