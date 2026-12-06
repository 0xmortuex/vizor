/** Argument validation for the screen:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { resolutionSizeSchema } from '../../shared/screen'
import type { InvokeMap, ScreenChannel } from '../../shared/ipc'

const none = z.tuple([])
const size = z.tuple([resolutionSizeSchema])

export const screenIpcArgSchemas: { [C in ScreenChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'screen:get': none,
  'screen:resApply': size,
  'screen:resBack': none,
  'screen:resAdd': z.tuple([z.object({ width: z.number().int().min(1).max(100000), height: z.number().int().min(1).max(100000) }).strict()]),
  'screen:resRemove': size,
  'screen:resFavourite': z.tuple([resolutionSizeSchema, z.boolean()]),
  'screen:resetBroken': none
}
