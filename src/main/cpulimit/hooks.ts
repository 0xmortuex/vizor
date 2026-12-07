/**
 * cpulimit: the session hooks the controller already calls, with "Keep background apps light" listening.
 * The inner hooks run FIRST and their errors propagate exactly as before. The caps are set and taken off on
 * the service's own queue; a failure is reported in plain words, never swallowed. Quitting is handled by
 * `CpuLimitService.shutdown`, awaited by the app.
 */
import type { SessionHooks } from '../controller'
import type { CpuLimitService } from './service'

type CpuSide = Pick<CpuLimitService, 'gameStarted' | 'gameExited'>

export function sessionHooksWithCpuLimit(inner: SessionHooks, cpu: CpuSide, report: (message: string) => void): SessionHooks {
  return {
    recoverOnStartup(notes, problems) {
      inner.recoverOnStartup(notes, problems)
    },
    gameStarted(game, applied) {
      inner.gameStarted(game, applied)
      cpu.gameStarted({ id: game.id, name: game.name, exe: game.exe }).catch((err: unknown) => report(err instanceof Error ? err.message : String(err)))
    },
    gameApplied(game, applied) {
      inner.gameApplied(game, applied)
    },
    gameExited(game, applied, problems, summary, notes) {
      inner.gameExited(game, applied, problems, summary, notes)
      cpu.gameExited({ id: game.id, name: game.name, exe: game.exe }).then(
        (left) => {
          for (const p of left) report(p)
        },
        (err: unknown) => report(err instanceof Error ? err.message : String(err))
      )
    },
    shutdown(problems, summaryFor) {
      inner.shutdown(problems, summaryFor)
    }
  }
}
