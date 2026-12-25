/** The doctor:* IPC handlers. Thin: the validated arguments go straight to DoctorService. */
import type { DoctorChannel, InvokeMap } from '../../shared/ipc'
import type { DoctorService } from './service'
import type { DoctorHistoryStore } from './history-store'
import type { HealthService } from '../health/service' // health

export type DoctorHandlers = {
  [C in DoctorChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createDoctorHandlers(doctor: DoctorService, health: HealthService, history: DoctorHistoryStore): DoctorHandlers {
  return {
    'doctor:run': () => doctor.run(),
    'doctor:last': () => history.get(),
    'doctor:history': () => history.list(),
    'doctor:report': (at) => history.report(at),
    'doctor:backupCancel': () => doctor.cancelRestore(),
    'doctor:diagnostics': () => doctor.writeDiagnostics(),
    'doctor:showDiagnostics': () => doctor.showDiagnostics(),
    'doctor:fpsDiag': () => doctor.fpsDiag(),
    'doctor:fpsTest': () => doctor.fpsTest(),
    'doctor:health': () => health.get(), // health
    'doctor:healthRefresh': () => health.refresh() // health
  }
}
