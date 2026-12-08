/** appout: the appout:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { AppOutChannel, InvokeMap } from '../../shared/ipc'
import type { AppOutService } from './service'

export type AppOutHandlers = {
  [C in AppOutChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createAppOutHandlers(svc: AppOutService): AppOutHandlers {
  return {
    'appout:state': () => svc.state(),
    'appout:set': ({ exe, flow, id }) => svc.setApp(exe, flow, id),
    'appout:resetAll': () => svc.resetAll(),
    'appout:resetBroken': () => svc.resetBroken()
  }
}
