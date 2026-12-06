/** Argument validation for the devwatch:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { usbInstanceIdSchema } from '../../shared/devwatch'
import type { DevwatchChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])
const idSchema = z.string().min(1).max(80)

export const devwatchIpcArgSchemas: { [C in DevwatchChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'devwatch:get': none,
  'devwatch:refresh': none,
  'devwatch:planFix': z.tuple([usbInstanceIdSchema]),
  'devwatch:applyFix': z.tuple([idSchema]),
  'devwatch:undoFix': z.tuple([idSchema]),
  'devwatch:resetBroken': none
}
