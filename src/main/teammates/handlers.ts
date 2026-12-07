/** The teammates:* IPC handlers (Clean up teammates). Thin: the validated arguments go straight to the service. */
import { z } from 'zod'
import { teammatesPatchSchema } from '../../shared/teammates'
import type { InvokeMap, TeammatesChannel } from '../../shared/ipc'
import type { TeammatesService } from './service'

export type TeammatesHandlers = {
  [C in TeammatesChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** openCablePage opens VB-Audio's cable page in the browser (refused in safe mode by the caller). */
export function createTeammatesHandlers(s: TeammatesService, openCablePage: () => Promise<void>): TeammatesHandlers {
  return {
    'teammates:subscribe': (on) => s.subscribe(on),
    'teammates:setEnabled': (on) => s.setEnabled(on),
    'teammates:set': (patch) => s.set(patch),
    'teammates:refreshDevices': () => s.refreshDevices(),
    'teammates:resetBroken': () => s.resetBroken(),
    'teammates:openCablePage': () => openCablePage()
  }
}

const none = z.tuple([])

export const teammatesIpcArgSchemas: { [C in TeammatesChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'teammates:subscribe': z.tuple([z.boolean()]),
  'teammates:setEnabled': z.tuple([z.boolean()]),
  'teammates:set': z.tuple([teammatesPatchSchema]),
  'teammates:refreshDevices': none,
  'teammates:resetBroken': none,
  'teammates:openCablePage': none
}
