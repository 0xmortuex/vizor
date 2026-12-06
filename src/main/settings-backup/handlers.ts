/** The backup:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { BackupChannel, InvokeMap } from '../../shared/ipc'
import type { SettingsBackupService } from './service'

export type BackupHandlers = {
  [C in BackupChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createBackupHandlers(service: SettingsBackupService): BackupHandlers {
  return {
    'backup:inventory': () => service.inventory(),
    'backup:export': (opts) => service.exportBackup(opts),
    'backup:preview': () => service.preview(),
    'backup:apply': (id, areas) => service.apply(id, areas),
    'backup:restart': () => service.restart()
  }
}
