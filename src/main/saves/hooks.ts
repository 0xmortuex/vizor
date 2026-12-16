/**
 * saves: the session hooks the controller already calls, with the save backup listening. The inner hooks run
 * FIRST and their errors propagate exactly as before. The copy runs on the service's own queue, so the end of
 * the session is never held up; a failure is reported, never swallowed.
 */
import type { SessionHooks } from '../controller'
import type { SavesService } from './service'
import { t } from '../i18n'

export function sessionHooksWithSaves(inner: SessionHooks, saves: Pick<SavesService, 'afterSession'>, report: (message: string) => void): SessionHooks {
  return {
    recoverOnStartup(notes, problems) {
      inner.recoverOnStartup(notes, problems)
    },
    gameStarted(game, applied) {
      inner.gameStarted(game, applied)
    },
    gameApplied(game, applied) {
      inner.gameApplied(game, applied)
    },
    gameExited(game, applied, problems, summary, notes) {
      inner.gameExited(game, applied, problems, summary, notes)
      saves.afterSession(game).catch((err: unknown) => report(t('saves.err.backupFailed', { game: game.name, error: err instanceof Error ? err.message : String(err) })))
    },
    shutdown(problems, summaryFor) {
      inner.shutdown(problems, summaryFor)
    }
  }
}
