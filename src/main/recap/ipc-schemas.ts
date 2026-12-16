/** Argument validation for the recap:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { recapSettingsSchema } from '../../shared/recap'
import type { InvokeMap, RecapChannel } from '../../shared/ipc'

const none = z.tuple([])
const key = z.string().min(1).max(64)

export const recapIpcArgSchemas: { [C in RecapChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'recap:get': none,
  'recap:dismiss': z.tuple([key, key]),
  'recap:setSettings': z.tuple([recapSettingsSchema]),
  'recap:resetBroken': none,
  'recap:weeklySeen': none // weekly
}
