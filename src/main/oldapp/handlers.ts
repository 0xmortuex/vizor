/** The oldapp:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, OldappChannel } from '../../shared/ipc'
import type { OldAppService } from './service'

export type OldappHandlers = {
  [C in OldappChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createOldappHandlers(service: OldAppService): OldappHandlers {
  return {
    'oldapp:get': () => service.status(),
    'oldapp:refresh': () => service.refresh(),
    'oldapp:dismiss': (kind) => service.dismiss(kind),
    'oldapp:remove': () => service.remove(),
    'oldapp:resetBroken': () => service.resetBroken()
  }
}
