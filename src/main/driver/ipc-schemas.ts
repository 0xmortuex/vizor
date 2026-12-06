/** Argument validation for the driver:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { driverTrackSchema } from '../../shared/driver'
import type { DriverChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const driverIpcArgSchemas: { [C in DriverChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'driver:get': none,
  'driver:check': none,
  'driver:setTrack': z.tuple([driverTrackSchema]),
  'driver:openDownload': z.tuple([z.string().max(300)]),
  'driver:resetBroken': none
}
