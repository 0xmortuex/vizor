/** limiter: argument validation for the limiter:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { limiterSettingsPatchSchema } from '../../shared/limiter'
import type { InvokeMap, LimiterChannel } from '../../shared/ipc'

const none = z.tuple([])

export const limiterIpcArgSchemas: { [C in LimiterChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'limiter:get': none,
  'limiter:set': z.tuple([limiterSettingsPatchSchema]),
  'limiter:resetBroken': none
}
