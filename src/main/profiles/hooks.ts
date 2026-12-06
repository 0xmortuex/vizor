/**
 * The controller's view of game profiles, and the restore-points owner. Kept here so app.ts only
 * wires them up.
 */
import type { GameProfile } from '../../shared/schemas'
import type { ProfilesHooks } from '../controller'
import type { RestoreOwner } from '../restore/service'
import type { ProfileEngine, ProfileStartResult } from './engine'
import { t } from '../i18n'

/** The toast for a game start: what was done, what failed, or that another game's profile is on. */
export function startToast(game: { name: string }, r: ProfileStartResult | null): { title: string; body: string } | null {
  if (!r) return null
  if (r.busyWith !== null) return { title: t('profiles.toast.busyTitle', { game: game.name }), body: t('profiles.toast.busyBody', { other: r.busyWith }) }
  if (r.failed.length > 0) {
    const lines = r.failed.map((f) => t('profiles.toast.failedLine', { step: t(`profiles.kind.${f.kind}`), error: f.error }))
    return { title: t('profiles.toast.failedTitle', { game: game.name }), body: lines.join('\n') }
  }
  if (r.applied === 0) return null
  return { title: t('profiles.toast.onTitle', { game: game.name }), body: t('profiles.toast.onBody', { count: r.applied }) }
}

/** `engine` is read at each call: it is created after the controller. */
export function profilesHooks(engine: () => ProfileEngine | null): ProfilesHooks {
  const need = (): ProfileEngine => {
    const e = engine()
    if (!e) throw new Error(t('profiles.err.notReady'))
    return e
  }
  return {
    recoverOnStartup: () => need().recoverOnStartup(),
    gameStarted: async (game: GameProfile) => startToast(game, await need().gameStarted({ id: game.id, name: game.name })),
    gameExited: (game: GameProfile) => need().gameExited({ id: game.id, name: game.name }),
    shutdown: async () => {
      const e = engine()
      return e ? e.shutdown() : []
    }
  }
}

/** History's Undo puts back ONE step, through the profile engine. */
export function profileOwner(engine: ProfileEngine): RestoreOwner {
  return {
    source: 'profile',
    current: (e) => engine.currentFor(e),
    hasRecord: async (e) => engine.hasRecord(e),
    undo: (e) => engine.undoEntry(e)
  }
}
