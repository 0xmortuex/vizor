/** The quickpanel:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, QpChannel } from '../../shared/ipc'
import type { QuickPanelService } from './service'

export type QpHandlers = {
  [C in QpChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createQpHandlers(s: QuickPanelService): QpHandlers {
  return {
    'quickpanel:get': () => s.snapshot(),
    'quickpanel:set': (patch) => s.set(patch),
    'quickpanel:setHotkey': (accelerator) => s.setHotkey(accelerator),
    'quickpanel:open': (open) => s.openFromPage(open),
    'quickpanel:resetBroken': () => s.resetBroken()
  }
}
