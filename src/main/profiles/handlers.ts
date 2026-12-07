/** The profiles:* IPC handlers. Thin: the validated arguments go straight to the engine. */
import type { InvokeMap, ProfilesChannel } from '../../shared/ipc'
import type { ProfileEngine } from './engine'
import type { OutputDevicesState } from '../../shared/profiles' // profaudio

export type ProfilesHandlers = {
  [C in ProfilesChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** profaudio: `outputDevices` lists the playback devices (the memory backend in safe mode). */
export function createProfilesHandlers(engine: ProfileEngine, outputDevices: () => Promise<OutputDevicesState>): ProfilesHandlers {
  return {
    'profiles:get': () => engine.state(),
    'profiles:set': (gameId, settings) => engine.set(gameId, settings),
    'profiles:retry': () => engine.retry(),
    'profiles:clearLog': () => engine.clearLog(),
    'profiles:resetBroken': () => engine.resetBroken(),
    'profiles:outputDevices': () => outputDevices() // profaudio
  }
}
