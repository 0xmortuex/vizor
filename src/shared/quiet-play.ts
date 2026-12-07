/**
 * dnd: the kinds of Windows notification "Quiet while I play" never holds (src/main/quiet-play.ts). Exactly
 * the kinds marked `safety` in ./notice-prefs.ts (tests/quiet-play.test.ts checks that the two agree),
 * written out so the list is explicit: what Vizor did or did not do around an anti-cheat or the bypass is
 * told at once, also in a game.
 */
import type { NoticeAbout } from './notice-targets'

export const QUIET_PLAY_EXEMPT: readonly NoticeAbout[] = ['gate', 'bypass-failed', 'bypass-stopped']
