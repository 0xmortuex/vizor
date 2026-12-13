/** pivottools: the pivottools:* IPC handlers and their argument validation (merged by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, PivotToolsChannel } from '../../shared/ipc'
import type { HardwareService } from './hardware'
import type { PivotToolsService } from './service'

const none = z.tuple([])

export const pivotToolsIpcArgSchemas: { [C in PivotToolsChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'pivottools:get': none,
  'pivottools:resKeep': none,
  'pivottools:resRevert': none,
  'pivottools:eyeHotkey': z.tuple([z.string().min(1).max(60).nullable()]),
  'pivottools:valorantPause': z.tuple([z.boolean()]),
  'pivottools:resetBroken': none,
  'pivottools:hardware': none,
  'pivottools:hardwareRefresh': none
}

export type PivotToolsHandlers = {
  [C in PivotToolsChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createPivotToolsHandlers(svc: PivotToolsService, hw: HardwareService): PivotToolsHandlers {
  return {
    'pivottools:get': () => svc.state(),
    'pivottools:resKeep': () => svc.keep(),
    'pivottools:resRevert': () => svc.revert('button'),
    'pivottools:eyeHotkey': (accel) => svc.setEyeHotkey(accel),
    'pivottools:valorantPause': (on) => svc.setValorantPause(on),
    'pivottools:resetBroken': () => svc.resetBroken(),
    'pivottools:hardware': () => hw.get(),
    'pivottools:hardwareRefresh': () => hw.refresh()
  }
}
