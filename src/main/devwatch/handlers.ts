/** The devwatch:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { DevwatchChannel, InvokeMap } from '../../shared/ipc'
import type { DevWatchService } from './service'

export type DevwatchHandlers = {
  [C in DevwatchChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createDevwatchHandlers(service: DevWatchService): DevwatchHandlers {
  return {
    'devwatch:get': () => service.snapshot(),
    'devwatch:refresh': () => service.refresh(),
    'devwatch:planFix': (deviceId) => service.planFix(deviceId),
    'devwatch:applyFix': (planId) => service.applyFix(planId),
    'devwatch:undoFix': (fixId) => service.undoFix(fixId),
    'devwatch:resetBroken': () => service.resetBroken()
  }
}
