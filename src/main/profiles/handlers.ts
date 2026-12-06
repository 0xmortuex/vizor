/** The profiles:* IPC handlers. Thin: the validated arguments go straight to the engine. */
import type { InvokeMap, ProfilesChannel } from '../../shared/ipc'
import type { ProfileEngine } from './engine'

export type ProfilesHandlers = {
  [C in ProfilesChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createProfilesHandlers(engine: ProfileEngine): ProfilesHandlers {
  return {
    'profiles:get': () => engine.state(),
    'profiles:set': (gameId, settings) => engine.set(gameId, settings),
    'profiles:retry': () => engine.retry(),
    'profiles:clearLog': () => engine.clearLog(),
    'profiles:resetBroken': () => engine.resetBroken()
  }
}
