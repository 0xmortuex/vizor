/** saves: the saves:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, SavesChannel } from '../../shared/ipc'
import type { SavesService } from './service'

export type SavesHandlers = {
  [C in SavesChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createSavesHandlers(svc: SavesService, pickFolder: () => Promise<string | null>): SavesHandlers {
  return {
    'saves:get': () => svc.snapshot(),
    'saves:loadList': () => svc.loadList(),
    'saves:game': (gameId) => svc.gameSaves(gameId),
    'saves:found': () => svc.found(),
    'saves:pickFolder': () => pickFolder(),
    'saves:restore': (gameId, copyId, kinds) => svc.restore(gameId, copyId, kinds)
  }
}
