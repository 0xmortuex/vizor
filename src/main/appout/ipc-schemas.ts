/** appout: argument validation for the appout:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { APPOUT_FLOWS } from '../../shared/appout'
import { mixerExeSchema } from '../../shared/mixer'
import type { AppOutChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const appOutIpcArgSchemas: { [C in AppOutChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'appout:state': none,
  'appout:set': z.tuple([z.object({ exe: mixerExeSchema, flow: z.enum(APPOUT_FLOWS), id: z.string().min(1).max(300).nullable() }).strict()]),
  'appout:resetAll': none,
  'appout:resetBroken': none
}
