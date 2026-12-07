/** cs2clips: argument validation for the cs2clips:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { cs2ClipsPatchSchema } from '../../shared/cs2clips'
import type { Cs2ClipsChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])
const iso = z.string().min(1).max(40)

export const cs2ClipsIpcArgSchemas: { [C in Cs2ClipsChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'cs2clips:get': none,
  'cs2clips:refresh': none,
  'cs2clips:update': z.tuple([cs2ClipsPatchSchema]),
  'cs2clips:install': none,
  'cs2clips:remove': none,
  'cs2clips:between': z.tuple([iso, iso]),
  'cs2clips:show': z.tuple([z.string().min(1).max(64)]),
  'cs2clips:simulate': z.tuple([z.number().int().min(1).max(5)]),
  'cs2clips:resetBroken': none
}
