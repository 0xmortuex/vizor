/** The autobackup:* IPC channels: argument validation (merged into ipcArgSchemas) and the thin handlers. */
import { z } from 'zod'
import type { AutoBackupChannel, InvokeMap } from '../../shared/ipc'
import { AUTO_BACKUP_FREQUENCIES, AUTO_FILE_PATTERN, AUTO_KEEP_MAX, AUTO_KEEP_MIN } from '../../shared/auto-backup'
import type { AutoBackupService } from './auto'

const none = z.tuple([])

export const autoBackupIpcArgSchemas: { [C in AutoBackupChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'autobackup:get': none,
  'autobackup:set': z.tuple([
    z
      .object({
        frequency: z.enum(AUTO_BACKUP_FREQUENCIES).optional(),
        keep: z.number().int().min(AUTO_KEEP_MIN).max(AUTO_KEEP_MAX).optional(),
        includeHistory: z.boolean().optional(),
        includeSoundFiles: z.boolean().optional()
      })
      .strict()
  ]),
  'autobackup:pickFolder': none,
  'autobackup:useDefaultFolder': none,
  'autobackup:runNow': none,
  'autobackup:preview': z.tuple([z.string().regex(AUTO_FILE_PATTERN)]),
  'autobackup:resetBroken': none
}

export type AutoBackupHandlers = {
  [C in AutoBackupChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createAutoBackupHandlers(service: AutoBackupService): AutoBackupHandlers {
  return {
    'autobackup:get': () => service.state(),
    'autobackup:set': (patch) => service.setSettings(patch),
    'autobackup:pickFolder': () => service.pickFolder(),
    'autobackup:useDefaultFolder': () => service.useDefaultFolder(),
    'autobackup:runNow': () => service.runOnce(),
    'autobackup:preview': (file) => service.preview(file),
    'autobackup:resetBroken': () => service.resetBroken()
  }
}
