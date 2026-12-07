/** dlpause: argument validation for the dlpause:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { dlPauseSettingsPatchSchema } from '../../shared/dlpause'
import type { DlPauseChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const dlPauseIpcArgSchemas: { [C in DlPauseChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'dlpause:get': none,
  'dlpause:set': z.tuple([dlPauseSettingsPatchSchema]),
  'dlpause:openSteamDownloads': none,
  'dlpause:resetBroken': none
}
