/** The vexlink:* IPC handlers (Settings › Tell Vex what I'm playing). Only vex-link.json and vex-bridge.json are written. */
import type { InvokeMap, VexLinkChannel } from '../../shared/ipc'
import type { VexLinkService } from './service'

export type VexLinkHandlers = {
  [C in VexLinkChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createVexLinkHandlers(svc: VexLinkService): VexLinkHandlers {
  return {
    'vexlink:get': () => svc.state(),
    'vexlink:setEnabled': (on) => svc.setEnabled(on),
    'vexlink:resetBroken': () => svc.resetBroken()
  }
}
