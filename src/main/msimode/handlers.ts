/** msimode: the msimode:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, MsiModeChannel } from '../../shared/ipc'
import type { MsiModeService } from './service'

export type MsiModeHandlers = {
  [C in MsiModeChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createMsiModeHandlers(svc: MsiModeService, showRegFile: () => Promise<void>): MsiModeHandlers {
  return {
    'msimode:get': () => svc.snapshot(),
    'msimode:plan': (instanceId, enable) => svc.plan(instanceId, enable),
    'msimode:apply': (planId) => svc.apply(planId),
    'msimode:undo': (changeId) => svc.undo(changeId),
    'msimode:showRegFile': () => showRegFile(),
    'msimode:resetBroken': () => svc.resetBroken()
  }
}
