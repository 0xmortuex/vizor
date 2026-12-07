/** corepark: the corepark:* IPC handlers and their argument checks. Thin: they go straight to the service. */
import { z } from 'zod'
import type { CoreParkChannel, InvokeMap } from '../../shared/ipc'
import type { CoreParkService } from './service'
import { t } from '../i18n'

const none = z.tuple([])

export const coreParkIpcArgSchemas: { [C in CoreParkChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'corepark:get': none,
  'corepark:putBack': none
}

export type CoreParkHandlers = {
  [C in CoreParkChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']>
}

export function createCoreParkHandlers(svc: CoreParkService, stepListed: () => boolean): CoreParkHandlers {
  return {
    'corepark:get': () => svc.state(),
    'corepark:putBack': async () => {
      // A step a profile still lists is put back by the profile ("Try again"), so its own record stays right.
      if (stepListed()) throw new Error(t('corepark.err.stepOn'))
      await svc.recoverLeftover()
      return svc.state()
    }
  }
}
