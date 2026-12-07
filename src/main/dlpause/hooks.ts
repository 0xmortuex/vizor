/**
 * dlpause: the session hooks the controller already calls, with "Pause downloads while I play" listening.
 * The inner hooks run FIRST and their errors propagate exactly as before. The limit is set and put back on
 * the service's own queue (it goes through the admin helper, which takes a moment); a failure is reported
 * with what failed, never swallowed. Quitting is handled by `DlPauseService.shutdown`, awaited by the app.
 */
import type { SessionHooks } from '../controller'
import type { DlPauseService } from './service'

type DlSide = Pick<DlPauseService, 'gameStarted' | 'gameExited'>

export function sessionHooksWithDlPause(inner: SessionHooks, dl: DlSide, report: (message: string) => void): SessionHooks {
  return {
    recoverOnStartup(notes, problems) {
      inner.recoverOnStartup(notes, problems)
    },
    gameStarted(game, applied) {
      inner.gameStarted(game, applied)
      dl.gameStarted({ id: game.id, name: game.name }).catch((err: unknown) => report(err instanceof Error ? err.message : String(err)))
    },
    gameApplied(game, applied) {
      inner.gameApplied(game, applied)
    },
    gameExited(game, applied, problems, summary, notes) {
      inner.gameExited(game, applied, problems, summary, notes)
      dl.gameExited({ id: game.id, name: game.name }).then(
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
