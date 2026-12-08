/** The micdoc:* IPC handlers ("Windows audio is broken for this mic"). Thin: no channel takes an argument. */
import { z } from 'zod'
import type { InvokeMap, MicDocChannel } from '../../shared/ipc'
import type { MicDocService } from './service'

export type MicDocHandlers = {
  [C in MicDocChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** openSettings opens Windows' sound settings (refused in safe mode by the caller). */
export function createMicDocHandlers(s: MicDocService, openSettings: () => Promise<void>): MicDocHandlers {
  return {
    'micdoc:get': () => s.state(),
    'micdoc:recheck': () => s.recheck(),
    'micdoc:dismiss': () => s.dismiss(),
    'micdoc:openSettings': () => openSettings(),
    'micdoc:restartAudio': () => s.restartAudio()
  }
}

const none = z.tuple([])

export const micdocIpcArgSchemas: { [C in MicDocChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'micdoc:get': none,
  'micdoc:recheck': none,
  'micdoc:dismiss': none,
  'micdoc:openSettings': none,
  'micdoc:restartAudio': none
}
