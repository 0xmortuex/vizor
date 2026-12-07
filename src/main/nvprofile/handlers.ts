/** nvprofile: the nvprofile:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, NvProfileChannel } from '../../shared/ipc'
import type { NvProfileService } from './service'

export type NvProfileHandlers = {
  [C in NvProfileChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createNvProfileHandlers(svc: NvProfileService): NvProfileHandlers {
  return {
    'nvprofile:get': (gameId) => svc.snapshot(gameId),
    'nvprofile:set': (gameId, choice) => svc.set(gameId, choice),
    'nvprofile:undo': (gameId, entryId) => svc.undo(gameId, entryId)
  }
}
