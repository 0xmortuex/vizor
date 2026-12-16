/** saves: argument validation for the saves:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, SavesChannel } from '../../shared/ipc'
import { SAVE_FILE_KINDS } from '../../shared/saves'

const none = z.tuple([])
const id = z.string().min(1).max(80)
// a copy folder name: 2026-12-16_14-05-33 (with -2 ... when two copies share the second)
const copyId = z.string().regex(/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d{1,3})?$/)

export const savesIpcArgSchemas: { [C in SavesChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'saves:get': none,
  'saves:loadList': none,
  'saves:game': z.tuple([id]),
  'saves:found': none,
  'saves:pickFolder': none,
  'saves:restore': z.tuple([id, copyId, z.array(z.enum(SAVE_FILE_KINDS)).min(1).max(SAVE_FILE_KINDS.length)])
}
