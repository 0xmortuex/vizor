/** The netq:* IPC handlers. Thin: the validated arguments go straight to NetqService. */
import type { InvokeMap, NetqChannel } from '../../shared/ipc'
import type { NetqService } from './service'
import type { WifiShield } from './wifi-service' // wifi
import type { WifiScanPause } from './wifi-scan-pause' // wifiscan
import type { PingHoursService } from './ping-hours' // pinghours

export type NetqHandlers = {
  [C in NetqChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createNetqHandlers(netq: NetqService, wifi: WifiShield, pingHours: PingHoursService, wifiScan: WifiScanPause): NetqHandlers {
  return {
    'netq:get': () => netq.get(),
    'netq:subscribe': (on) => netq.subscribe(on),
    'netq:focusGame': (id) => netq.focusGame(id),
    'netq:addTarget': (input) => netq.addTarget(input),
    'netq:removeTarget': (id) => netq.removeTarget(id),
    'netq:restoreTargets': () => netq.restoreDefaultTargets(),
    'netq:setGameServers': (id, servers) => netq.setGameServers(id, servers),
    'netq:settings': (s) => netq.setSettings(s),
    'netq:dnsBench': () => netq.runDnsBench(),
    'netq:doctor': () => netq.runDoctor(),
    'netq:wifi': () => wifi.snapshot(), // wifi
    'netq:wifiScanPause': async (on) => (await wifiScan.setEnabled(on), wifi.snapshot()), // wifiscan
    'netq:pingHours': () => pingHours.snapshot() // pinghours
  }
}
