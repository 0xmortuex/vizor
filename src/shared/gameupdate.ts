/**
 * gameupdate: "Patch broke my game". A crash or a slow session that came right after the game's own
 * program file changed (a patch or a reinstall) is marked, so the person blames the update and not the PC.
 *
 * Pure: everything is worked out from the stored sessions (context.exeSize / exeModified, crash, summary.avgFps),
 * so nothing new is stored and it survives app restarts.
 */
import type { SessionRecord } from './sessions'
import { exeStamp, exeStampChanged, median, usableSession } from './regression'

/** A session is slow when its average FPS is at least this share below the game's usual (median) FPS. */
export const SLOW_SHARE = 0.2
/** Earlier sessions with FPS data the game needs before any session can be called slow. */
export const SLOW_MIN_EARLIER = 3

/** The game's sessions that started before `s`, oldest first (any order in, other games ignored). */
function earlierOf(sessions: readonly SessionRecord[], s: SessionRecord): SessionRecord[] {
  return sessions.filter((x) => x.gameId === s.gameId && x.id !== s.id && x.startedAt < s.startedAt).sort((a, b) => a.startedAt.localeCompare(b.startedAt))
}

/** The game was updated right before `s`: its program file differs from the last earlier session that read it. */
export function updatedBefore(earlier: readonly SessionRecord[], s: SessionRecord): boolean {
  const now = exeStamp(s.context)
  if (now === undefined) return false
  for (let i = earlier.length - 1; i >= 0; i--) {
    const before = exeStamp((earlier[i] as SessionRecord).context)
    if (before !== undefined) return exeStampChanged(before, now)
  }
  return false
}

/** Average FPS at least SLOW_SHARE below the median of the earlier sessions with FPS data (needs SLOW_MIN_EARLIER of them).
 * Sessions too short to compare (menus, a quick look) never count, as in the "What changed?" finder. */
export function isSlow(earlier: readonly SessionRecord[], s: SessionRecord): boolean {
  if (!usableSession(s)) return false
  const fps = s.summary?.avgFps
  if (fps === null || fps === undefined) return false
  const before = earlier.filter(usableSession).map((x) => x.summary?.avgFps).filter((v): v is number => v !== null && v !== undefined)
  if (before.length < SLOW_MIN_EARLIER) return false
  return fps <= (median(before) as number) * (1 - SLOW_SHARE)
}

export interface GameUpdateNote {
  /** What went wrong after the update; a crash wins over slow. */
  kind: 'crash' | 'slow'
  /** When the game's program file was changed (ISO). */
  updatedAt: string
  /** The game's previous session neither crashed nor was slow. */
  ranFine: boolean
  /** The first problem seen with this program file, so its notification is shown (once per update). */
  notify: boolean
}

/** The note for `s` when it crashed or was slow right after a game update, else null. */
export function gameUpdateNote(sessions: readonly SessionRecord[], s: SessionRecord): GameUpdateNote | null {
  const earlier = earlierOf(sessions, s)
  const kind = s.crash ? 'crash' : isSlow(earlier, s) ? 'slow' : null
  if (kind === null || !updatedBefore(earlier, s)) return null
  const prev = earlier[earlier.length - 1]
  const ranFine = prev !== undefined && !prev.crash && !isSlow(earlier.slice(0, -1), prev)
  const updatedAt = s.context?.exeModified as string
  // Once per update: a file seen before (an update rolled back and redone) was already told about.
  const notify = !earlier.some((x) => x.context?.exeModified === updatedAt)
  return { kind, updatedAt, ranFine, notify }
}
