/** Argument validation for the backup:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { BackupChannel, InvokeMap } from '../../shared/ipc'
import { BACKUP_AREAS } from '../../shared/settings-backup'

const none = z.tuple([])
const areas = z.array(z.enum(BACKUP_AREAS)).max(BACKUP_AREAS.length)

export const backupIpcArgSchemas: { [C in BackupChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'backup:inventory': none,
  'backup:export': z.tuple([z.object({ areas, includeSoundFiles: z.boolean() }).strict()]),
  'backup:preview': none,
  'backup:apply': z.tuple([z.string().regex(/^backup-\d{1,9}$/), areas]),
  'backup:restart': none
}
