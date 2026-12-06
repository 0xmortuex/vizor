/**
 * The session hooks the controller already calls, with the game recap listening. The inner hooks run
 * FIRST and their errors propagate exactly as before; the recap is built afterwards, and a failure there
 * is reported (with what failed), never swallowed and never blamed on the session history.
 */
import type { SessionHooks } from '../controller'
import type { SessionRecord } from '../../shared/sessions'
import { t } from '../i18n'
import type { RecapService } from './service'

export interface SessionLookups {
  activeSessions(): { id: string; gameId: string }[]
  finished(id: string): SessionRecord | undefined
}

type RecapSide = Pick<RecapService, 'gameStarted' | 'sessionFinished' | 'forget'>

export function sessionHooksWithRecap(inner: SessionHooks, sessions: SessionLookups, recap: RecapSide, report: (message: string) => void): SessionHooks {
  const safely = (fn: () => void): void => {
    try {
      fn()
    } catch (err) {
      report(t('recap.err.report', { error: err instanceof Error ? err.message : String(err) }))
    }
  }
  return {
    recoverOnStartup(notes, problems) {
      // A session a crash left behind has no frame data or ping: no recap.
      inner.recoverOnStartup(notes, problems)
    },
    gameStarted(game, applied) {
      inner.gameStarted(game, applied)
      safely(() => recap.gameStarted(game.id))
    },
    gameApplied(game, applied) {
      inner.gameApplied(game, applied)
    },
    gameExited(game, applied, problems, summary, notes) {
      const id = sessions.activeSessions().find((a) => a.gameId === game.id)?.id
      inner.gameExited(game, applied, problems, summary, notes)
      safely(() => {
        const rec = id === undefined ? undefined : sessions.finished(id)
        if (rec) recap.sessionFinished(rec, true)
        else recap.forget(game.id)
      })
    },
    shutdown(problems, summaryFor) {
      const ids = sessions.activeSessions().map((a) => a.id)
      inner.shutdown(problems, summaryFor)
      for (const id of ids) {
        safely(() => {
          const rec = sessions.finished(id)
          if (rec) recap.sessionFinished(rec, false)
        })
      }
    }
  }
}
