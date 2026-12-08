/** hpeq: the hpeq:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { HpEqChannel, InvokeMap } from '../../shared/ipc'
import type { HpEqService } from './service'

export type HpEqHandlers = {
  [C in HpEqChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** `openSource` opens AutoEq's page on GitHub (refused in safe mode by the caller). */
export function createHpEqHandlers(svc: HpEqService, openSource: () => Promise<void>): HpEqHandlers {
  return {
    'hpeq:get': () => svc.state(),
    'hpeq:refresh': () => svc.refresh(),
    'hpeq:search': (query) => svc.search(query),
    'hpeq:refreshIndex': () => svc.refreshIndex(),
    'hpeq:choose': (model) => svc.choose(model),
    'hpeq:setEnabled': (on) => svc.setEnabled(on),
    'hpeq:compare': (on) => svc.compare(on),
    'hpeq:setDevice': (device) => svc.setDevice(device),
    'hpeq:openSource': () => openSource(),
    'hpeq:resetBroken': () => svc.resetBroken()
  }
}
