/** hpeq: argument validation for the hpeq:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { eqDeviceSchema } from '../../shared/footeq'
import { hpModelSchema } from '../../shared/hpeq'
import type { HpEqChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const hpEqIpcArgSchemas: { [C in HpEqChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'hpeq:get': none,
  'hpeq:refresh': none,
  'hpeq:search': z.tuple([z.string().max(200)]),
  'hpeq:refreshIndex': none,
  'hpeq:choose': z.tuple([hpModelSchema]),
  'hpeq:setEnabled': z.tuple([z.boolean()]),
  'hpeq:compare': z.tuple([z.boolean()]),
  'hpeq:setDevice': z.tuple([eqDeviceSchema.nullable()]),
  'hpeq:openSource': none,
  'hpeq:resetBroken': none
}
