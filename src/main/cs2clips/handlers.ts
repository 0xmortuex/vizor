/** cs2clips: the cs2clips:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { Cs2ClipsChannel, InvokeMap } from '../../shared/ipc'
import type { Cs2ClipsService } from './service'

export type Cs2ClipsHandlers = {
  [C in Cs2ClipsChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export interface Cs2ClipsHandlerDeps {
  service: Cs2ClipsService
  /** Show a file in Explorer (safe mode raises: nothing outside the window is opened). */
  showInFolder: (file: string) => void
}

export function createCs2ClipsHandlers(d: Cs2ClipsHandlerDeps): Cs2ClipsHandlers {
  const s = d.service
  return {
    'cs2clips:get': () => s.state(),
    'cs2clips:refresh': () => s.refresh(),
    'cs2clips:update': (patch) => s.update(patch),
    'cs2clips:install': () => s.install(),
    'cs2clips:remove': () => s.remove(),
    'cs2clips:between': (from, to) => s.between(from, to),
    // Only a path the clip list holds can be shown: the renderer names the clip, never a path.
    'cs2clips:show': (id) => d.showInFolder(s.pathOf(id)),
    'cs2clips:simulate': (kills) => s.simulate(kills),
    'cs2clips:resetBroken': () => s.resetBroken()
  }
}
