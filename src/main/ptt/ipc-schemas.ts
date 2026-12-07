/** ptt: argument validation for the ptt:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { pttPatchSchema } from '../../shared/ptt'
import type { InvokeMap, PttChannel } from '../../shared/ipc'

const none = z.tuple([])

export const pttIpcArgSchemas: { [C in PttChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'ptt:get': none,
  'ptt:set': z.tuple([pttPatchSchema]),
  'ptt:devices': none,
  'ptt:resetBroken': none
}
