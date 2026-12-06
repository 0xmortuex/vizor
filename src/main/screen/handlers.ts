/** The screen:* IPC handlers. Thin: the validated arguments go straight to the services. */
import type { InvokeMap, ScreenChannel } from '../../shared/ipc'
import type { ResolutionService } from './resolution'

export type ScreenHandlers = {
  [C in ScreenChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export interface ScreenHandlerDeps {
  resolution: ResolutionService
}

export function createScreenHandlers(d: ScreenHandlerDeps): ScreenHandlers {
  return {
    'screen:get': () => d.resolution.state(),
    'screen:resApply': (size) => d.resolution.apply(size),
    'screen:resBack': () => d.resolution.goBack(),
    'screen:resAdd': (size) => d.resolution.add(size),
    'screen:resRemove': (size) => d.resolution.remove(size),
    'screen:resFavourite': (size, favourite) => d.resolution.setFavourite(size, favourite),
    'screen:resetBroken': () => d.resolution.resetBroken()
  }
}
