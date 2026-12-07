/** Argument validation for the obs:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { obsPatchSchema } from '../../shared/obs'
import type { InvokeMap, ObsChannel } from '../../shared/ipc'

const none = z.tuple([])

export const obsIpcArgSchemas: { [C in ObsChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'obs:get': none,
  'obs:update': z.tuple([obsPatchSchema]),
  'obs:setPassword': z.tuple([z.string().max(256).nullable()]),
  'obs:connect': none,
  'obs:disconnect': none,
  'obs:scenes': none,
  'obs:setHotkey': z.tuple([z.string().min(1).max(80).nullable()]),
  'obs:saveClip': none,
  'obs:showClips': z.tuple([z.string().min(1).max(64), z.string().min(1).max(64)]),
  'obs:resetBroken': none
}
