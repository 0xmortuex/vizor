/** The launch:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, LaunchChannel } from '../../shared/ipc'
import type { LaunchService } from './service'

export type LaunchHandlers = {
  [C in LaunchChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** `pickExe` opens the file dialog (app.ts owns the window); it resolves to null when it was cancelled. */
export function createLaunchHandlers(service: LaunchService, pickExe: (gameId: string) => Promise<string | null>): LaunchHandlers {
  return {
    'launch:get': () => service.state(),
    'launch:play': (gameId) => service.play(gameId),
    'launch:undo': () => service.undo(),
    'launch:pickExe': async (gameId) => {
      const file = await pickExe(gameId)
      return file === null ? null : service.setExe(gameId, file)
    },
    'launch:clearExe': (gameId) => service.clearExe(gameId),
    'launch:resetBroken': () => service.resetBroken()
  }
}
