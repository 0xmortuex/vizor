/** Argument validation for the launch:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, LaunchChannel } from '../../shared/ipc'

const none = z.tuple([])
const gameId = z.tuple([z.string().min(1).max(80)])

export const launchIpcArgSchemas: { [C in LaunchChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'launch:get': none,
  'launch:play': gameId,
  'launch:undo': none,
  'launch:pickExe': gameId,
  'launch:clearExe': gameId,
  'launch:resetBroken': none
}
