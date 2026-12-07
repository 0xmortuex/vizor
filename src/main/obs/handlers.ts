/** The obs:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, ObsChannel } from '../../shared/ipc'
import type { ObsService } from './service'

export type ObsHandlers = {
  [C in ObsChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export interface ObsHandlerDeps {
  service: ObsService
  /** The clip paths of one recap (game id, session id); empty when it has none. */
  clipsOf: (gameId: string, sessionId: string) => string[]
  /** Show a file in Explorer (safe mode raises: nothing outside the window is opened). */
  showInFolder: (file: string) => void
}

export function createObsHandlers(d: ObsHandlerDeps): ObsHandlers {
  const s = d.service
  return {
    'obs:get': () => s.state(),
    'obs:update': (patch) => s.update(patch),
    'obs:setPassword': (password) => s.setPassword(password),
    'obs:connect': () => s.connect(),
    'obs:disconnect': () => s.disconnect(),
    'obs:scenes': () => s.loadScenes(),
    'obs:setHotkey': (accelerator) => s.setHotkey(accelerator),
    'obs:saveClip': async () => {
      await s.saveClip()
      return s.state()
    },
    // Only a path the recap holds can be shown: the renderer names the recap, never a path.
    'obs:showClips': (gameId, sessionId) => {
      const clips = d.clipsOf(gameId, sessionId)
      const last = clips[clips.length - 1]
      if (last === undefined) throw new Error(s.noClipsText())
      d.showInFolder(last)
    },
    'obs:resetBroken': () => s.resetBroken()
  }
}
