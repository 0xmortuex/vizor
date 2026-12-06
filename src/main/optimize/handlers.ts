/** The optimize:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, OptimizeChannel } from '../../shared/ipc'
import type { OptimizeService } from './service'

export type OptimizeHandlers = {
  [C in OptimizeChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createOptimizeHandlers(svc: OptimizeService): OptimizeHandlers {
  return {
    'optimize:get': () => svc.state(),
    'optimize:plan': () => svc.makePlan(),
    'optimize:apply': (req) => svc.apply(req),
    'optimize:undo': () => svc.undoAll(),
    'optimize:resetBroken': () => svc.resetBroken()
  }
}
