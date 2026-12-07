/** limiter: the limiter:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, LimiterChannel } from '../../shared/ipc'
import type { LimiterService } from './service'

export type LimiterHandlers = {
  [C in LimiterChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createLimiterHandlers(svc: LimiterService): LimiterHandlers {
  return {
    'limiter:get': () => svc.snapshot(),
    'limiter:set': (patch) => svc.setSettings(patch),
    'limiter:resetBroken': () => svc.resetBroken()
  }
}
