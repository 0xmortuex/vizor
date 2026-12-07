/** footeq: argument validation for the footeq:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { eqPresetIdSchema, footEqPatchSchema } from '../../shared/footeq'
import type { FootEqChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const footEqIpcArgSchemas: { [C in FootEqChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'footeq:get': none,
  'footeq:refresh': none,
  'footeq:connect': none,
  'footeq:disconnect': none,
  'footeq:choose': z.tuple([eqPresetIdSchema]),
  'footeq:update': z.tuple([footEqPatchSchema]),
  'footeq:openDownload': none,
  'footeq:resetBroken': none
}
