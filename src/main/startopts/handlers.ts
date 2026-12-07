/** The startopts:* IPC handlers (Settings › Startup). Only start-options.json is written. */
import type { InvokeMap, StartOptsChannel } from '../../shared/ipc'
import type { StartOptsService } from './service'

export type StartOptsHandlers = {
  [C in StartOptsChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createStartOptsHandlers(svc: StartOptsService): StartOptsHandlers {
  return {
    'startopts:get': () => svc.state(),
    'startopts:update': (patch) => svc.update(patch),
    'startopts:resetBroken': () => svc.resetBroken()
  }
}
