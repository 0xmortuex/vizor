/** msimode: argument validation for the msimode:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { pciInstanceIdSchema } from '../../shared/msimode'
import type { InvokeMap, MsiModeChannel } from '../../shared/ipc'

const none = z.tuple([])
const idSchema = z.string().min(1).max(80)

export const msiModeIpcArgSchemas: { [C in MsiModeChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'msimode:get': none,
  'msimode:plan': z.tuple([pciInstanceIdSchema, z.boolean()]),
  'msimode:apply': z.tuple([idSchema]),
  'msimode:undo': z.tuple([idSchema]),
  'msimode:showRegFile': none,
  'msimode:resetBroken': none
}
