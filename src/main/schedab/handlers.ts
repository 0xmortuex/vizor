/** schedab: the schedab:* IPC handlers. Thin: the validated arguments go straight to the services. */
import type { InvokeMap, SchedabChannel } from '../../shared/ipc'
import type { SchedSnapshot } from '../../shared/schedab'
import type { SchedAbService } from './ab-service'
import type { SchedService } from './service'

export type SchedabHandlers = {
  [C in SchedabChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export async function schedSnapshot(sched: SchedService, ab: SchedAbService, gameId: string | null): Promise<SchedSnapshot> {
  return { ...(await sched.snapshot()), ab: gameId === null ? null : ab.snapshot(gameId) }
}

export function createSchedabHandlers(sched: SchedService, ab: SchedAbService): SchedabHandlers {
  return {
    'schedab:get': (gameId) => schedSnapshot(sched, ab, gameId),
    'schedab:ab': (gameId) => ab.snapshot(gameId),
    'schedab:apply': async (preset, gameId) => {
      await sched.applyPreset(preset)
      return schedSnapshot(sched, ab, gameId)
    },
    'schedab:undo': async (gameId) => {
      await sched.undo()
      return schedSnapshot(sched, ab, gameId)
    },
    'schedab:abStart': async (gameId, a, b) => {
      await ab.start(gameId, a, b)
      return schedSnapshot(sched, ab, gameId)
    },
    'schedab:abStop': async (gameId) => {
      await ab.stop(gameId)
      return schedSnapshot(sched, ab, gameId)
    },
    'schedab:abKeep': async (gameId, arm) => {
      await ab.keep(gameId, arm)
      return schedSnapshot(sched, ab, gameId)
    }
  }
}
