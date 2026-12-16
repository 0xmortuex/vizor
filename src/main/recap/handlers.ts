/** The recap:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, RecapChannel } from '../../shared/ipc'
import type { RecapService } from './service'

export type RecapHandlers = {
  [C in RecapChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createRecapHandlers(s: RecapService): RecapHandlers {
  return {
    'recap:get': () => s.snapshot(),
    'recap:dismiss': (gameId, sessionId) => s.dismiss(gameId, sessionId),
    'recap:setSettings': (settings) => s.setSettings(settings),
    'recap:resetBroken': () => s.resetBroken(),
    'recap:weeklySeen': () => s.weeklySeen() // weekly
  }
}
