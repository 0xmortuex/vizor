/** dlpause: the dlpause:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { DlPauseChannel, InvokeMap } from '../../shared/ipc'
import type { DlPauseService } from './service'

export type DlPauseHandlers = {
  [C in DlPauseChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createDlPauseHandlers(svc: DlPauseService, openSteamDownloads: () => Promise<void>): DlPauseHandlers {
  return {
    'dlpause:get': () => svc.snapshot(),
    'dlpause:set': (patch) => svc.setSettings(patch),
    'dlpause:openSteamDownloads': () => openSteamDownloads(),
    'dlpause:resetBroken': () => svc.resetBroken()
  }
}
