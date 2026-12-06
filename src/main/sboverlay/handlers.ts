/** The sboverlay:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, SboChannel } from '../../shared/ipc'
import type { SbOverlayService } from './service'

export type SboHandlers = {
  [C in SboChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createSboHandlers(s: SbOverlayService): SboHandlers {
  return {
    'sboverlay:get': () => s.snapshot(),
    'sboverlay:set': (patch) => s.set(patch),
    'sboverlay:setHotkey': (accelerator) => s.setHotkey(accelerator),
    'sboverlay:preview': () => s.preview(),
    'sboverlay:resetBroken': () => s.resetBroken()
  }
}
