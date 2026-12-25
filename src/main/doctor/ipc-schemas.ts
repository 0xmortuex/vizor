/** Argument validation for the doctor:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { DoctorChannel, InvokeMap } from '../../shared/ipc'

const none = z.tuple([])

export const doctorIpcArgSchemas: { [C in DoctorChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'doctor:run': none,
  'doctor:last': none,
  'doctor:history': none,
  'doctor:report': z.tuple([z.string().max(64).nullable()]),
  'doctor:backupCancel': none,
  'doctor:diagnostics': none,
  'doctor:showDiagnostics': none,
  'doctor:fpsDiag': none,
  'doctor:fpsTest': none,
  'doctor:health': none, // health
  'doctor:healthRefresh': none // health
}
