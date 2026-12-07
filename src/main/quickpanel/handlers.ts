/** The quickpanel:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, QpChannel, QpPadChannel } from '../../shared/ipc'
import type { QuickPanelService } from './service'
import type { QpPadService } from './pad-service' // pad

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

// pad: the controller's handlers
export type QpPadHandlers = {
  [C in QpPadChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createQpPadHandlers(s: QpPadService): QpPadHandlers {
  return {
    'quickpanel:padGet': () => s.snapshot(),
    'quickpanel:padSet': (patch) => s.set(patch),
    'quickpanel:padResetBroken': () => s.resetBroken()
  }
}
