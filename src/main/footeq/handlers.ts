/** footeq: the footeq:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { FootEqChannel, InvokeMap } from '../../shared/ipc'
import type { FootEqService } from './service'

export type FootEqHandlers = {
  [C in FootEqChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** `openDownload` opens EAPO's download page (refused in safe mode by the caller). */
export function createFootEqHandlers(svc: FootEqService, openDownload: () => Promise<void>): FootEqHandlers {
  return {
    'footeq:get': () => svc.state(),
    'footeq:refresh': () => svc.refresh(),
    'footeq:connect': () => svc.connect(),
    'footeq:disconnect': () => svc.disconnect(),
    'footeq:choose': (id) => svc.choose(id),
    'footeq:update': (patch) => svc.update(patch),
    'footeq:openDownload': () => openDownload(),
    'footeq:resetBroken': () => svc.resetBroken()
  }
}
