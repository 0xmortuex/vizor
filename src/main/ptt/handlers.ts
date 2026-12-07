/** ptt: the ptt:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, PttChannel } from '../../shared/ipc'
import type { PttService } from './service'

export type PttHandlers = {
  [C in PttChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createPttHandlers(svc: PttService): PttHandlers {
  return {
    'ptt:get': () => svc.snapshot(),
    'ptt:set': (patch) => svc.set(patch),
    'ptt:devices': () => svc.devices(),
    'ptt:resetBroken': () => svc.resetBroken()
  }
}
