/** The netfix:* IPC handler: runs the read-only probes for one choice. */
import type { NetfixChannel, InvokeMap } from '../../shared/ipc'
import { runNetfixProbes, type NetfixProbeDeps } from './probe'

export type NetfixHandlers = {
  [C in NetfixChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createNetfixHandlers(deps: NetfixProbeDeps, fake: boolean): NetfixHandlers {
  return {
    'netfix:check': async (target) => ({ ...(await runNetfixProbes(target, deps)), fake })
  }
}
