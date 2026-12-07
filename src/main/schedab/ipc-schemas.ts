/** schedab: argument validation for the schedab:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { idSchema } from '../../shared/schemas'
import { schedPresetIdSchema } from '../../shared/schedab'
import type { InvokeMap, SchedabChannel } from '../../shared/ipc'

const game = idSchema.nullable()

export const schedabIpcArgSchemas: { [C in SchedabChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'schedab:get': z.tuple([game]),
  'schedab:ab': z.tuple([idSchema]),
  'schedab:apply': z.tuple([schedPresetIdSchema, game]),
  'schedab:undo': z.tuple([game]),
  'schedab:abStart': z.tuple([idSchema, schedPresetIdSchema, schedPresetIdSchema]),
  'schedab:abStop': z.tuple([idSchema]),
  'schedab:abKeep': z.tuple([idSchema, z.enum(['a', 'b'])])
}
