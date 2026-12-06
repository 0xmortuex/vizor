/** The driver:* IPC handlers (graphics driver check). Read-only except for the cache file and opening a vendor page. */
import type { DriverChannel, InvokeMap } from '../../shared/ipc'
import type { DriverService } from './service'

export type DriverHandlers = {
  [C in DriverChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createDriverHandlers(svc: DriverService): DriverHandlers {
  return {
    'driver:get': () => svc.snapshot(),
    'driver:check': () => svc.check(),
    'driver:setTrack': (track) => svc.setTrack(track),
    'driver:openDownload': (url) => svc.openDownloadPage(url),
    'driver:resetBroken': () => svc.resetBroken()
  }
}
