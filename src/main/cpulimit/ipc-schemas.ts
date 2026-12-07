/** cpulimit: argument validation for the cpulimit:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { cpuLimitSettingsPatchSchema } from '../../shared/cpulimit'
import type { CpuLimitChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const cpuLimitIpcArgSchemas: { [C in CpuLimitChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'cpulimit:get': none,
  'cpulimit:set': z.tuple([cpuLimitSettingsPatchSchema]),
  'cpulimit:resetBroken': none
}
