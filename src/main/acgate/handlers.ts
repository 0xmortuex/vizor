/** The acgate:* IPC handlers. Thin: the validated arguments go straight to the services. */
import type { AcgateChannel, InvokeMap } from '../../shared/ipc'
import type { AcGateService } from './service'

export type AcgateHandlers = {
  [C in AcgateChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export interface AcgateHandlerDeps {
  gate: AcGateService
  /** The controller's "skip risky actions this session". */
  skipSession(gameId: string): Promise<InvokeMap['acgate:skipSession']['result']>
  /** uxfix: opens a Windows address (shell.openExternal); raises in safe mode. */
  openExternal(uri: string): Promise<void>
}

/** uxfix: Windows Security › Device security › Core isolation details (the route Windows Security itself registers). */
export const CORE_ISOLATION_URI = 'windowsdefender://coreisolation/'

export function createAcgateHandlers(d: AcgateHandlerDeps): AcgateHandlers {
  return {
    'acgate:table': () => d.gate.table,
    'acgate:scanDrivers': () => d.gate.scan(),
    'acgate:skipSession': (gameId) => d.skipSession(gameId),
    'acgate:openCoreIsolation': () => d.openExternal(CORE_ISOLATION_URI) // uxfix
  }
}
