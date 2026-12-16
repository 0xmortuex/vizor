/** The mousecheck:* IPC handlers and their argument validation (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, MouseCheckChannel } from '../../shared/ipc'
import { mouseRateSchema, padResultSchema } from '../../shared/mousecheck'
import { QP_PAD_SLOTS } from '../../shared/qp-pad'
import type { MouseCheckService } from './service'
import type { MouseAccelService } from '../mouseaccel/service'

export type MouseCheckHandlers = {
  [C in MouseCheckChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createMouseCheckHandlers(s: MouseCheckService, accel: MouseAccelService): MouseCheckHandlers {
  return {
    'mousecheck:get': () => s.state(),
    'mousecheck:save': (rate) => s.save(rate),
    'mousecheck:pads': () => s.pads(),
    'mousecheck:padRead': (slot) => s.padRead(slot),
    'mousecheck:savePad': (result) => s.savePad(result),
    'mousecheck:accelOff': () => accel.turnOff() // mouseaccel
  }
}

const none = z.tuple([])

export const mousecheckIpcArgSchemas: { [C in MouseCheckChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'mousecheck:get': none,
  'mousecheck:save': z.tuple([mouseRateSchema]),
  'mousecheck:pads': none,
  'mousecheck:padRead': z.tuple([z.number().int().min(0).max(QP_PAD_SLOTS.length - 1)]),
  'mousecheck:savePad': z.tuple([padResultSchema]),
  'mousecheck:accelOff': none // mouseaccel
}
