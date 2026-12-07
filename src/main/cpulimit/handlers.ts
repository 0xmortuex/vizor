/** cpulimit: the cpulimit:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { CpuLimitChannel, InvokeMap } from '../../shared/ipc'
import type { CpuLimitService } from './service'

export type CpuLimitHandlers = {
  [C in CpuLimitChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createCpuLimitHandlers(svc: CpuLimitService): CpuLimitHandlers {
  return {
    'cpulimit:get': () => svc.snapshot(),
    'cpulimit:set': (patch) => svc.setSettings(patch),
    'cpulimit:resetBroken': () => svc.resetBroken()
  }
}
