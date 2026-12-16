/**
 * Where a click on a Windows notification takes the person. Every notification Vizor shows names what it
 * is about here, so none of them is a dead click: the window is shown and focused, the page opens and,
 * when the notice is about one element, the page scrolls to it and highlights it (the header search's
 * scroll-to / highlight, `data-search-id` / `searchId`). tests/notice-targets.test.ts checks the mapping
 * and that every anchor exists on its page.
 */
import type { PageId } from './nav'

export type NoticeAbout =
  | 'boost-ready' // a game started whose boost waits for "Apply"
  | 'weak-game' // a program with a shared name counted as the game
  | 'bypass-failed' // the bypass could not be started for a game
  | 'refresh-failed' // the game's refresh rate could not be set
  | 'crosshair-failed' // the crosshair could not be shown (game start or hotkey/tray)
  | 'scene' // a scene was applied for a game
  | 'profile' // a game profile was applied
  | 'gate' // the anti-cheat gate warned about or skipped something
  | 'drivers' // drivers worth a look for a kernel anti-cheat
  | 'bypass-stopped' // the bypass was stopped before a game
  | 'risky-skipped' // the person chose to skip risky actions for this session
  | 'recap' // the game recap after a game
  | 'battery' // a device battery is low
  | 'auto-backup' // autobackup: an automatic backup failed or left out a damaged file
  | 'kill-clip' // cs2clips: a clip of the person's own CS2 kill was saved
  | 'drift' // drift: Windows undid a tweak Vizor made (or Vizor re-applied it by itself)
  | 'bypass-auto' // dashwarn: the bypass started or stopped because Roblox / Discord opened or closed
  | 'weekly' // weekly: last week's recap is ready (Mondays)
  | 'shader-driver' // shaderdriver: a new graphics driver; the old shader caches wait in the Cleaner
  | 'crash' // crash: a game crashed; the click opens its session in Sessions › History
  | 'shader-warmup' // warmup: a game's first launch after a shader clean or a driver update (its session is a warm-up)
  | 'start-fail' // startfail: a game closed right after starting and needs a Microsoft runtime; the click opens its session
  | 'discord-clips' // clips: Discord's Clips recorder is busy during a game (once per game); the click opens Sessions › History

export interface NoticeTarget {
  page: PageId
  gameId?: string
  /** The element to scroll to and highlight (`data-search-id` / `searchId`). */
  anchor?: string
}

const TARGETS: Readonly<Record<NoticeAbout, { page: PageId; anchor?: string; perGame: boolean }>> = {
  'boost-ready': { page: 'boost', anchor: 'boost.game', perGame: true },
  'weak-game': { page: 'games', perGame: true },
  'bypass-failed': { page: 'bypass', anchor: 'p.perf.bypass.bypass.page.profiles', perGame: false },
  'refresh-failed': { page: 'games', perGame: true },
  'crosshair-failed': { page: 'crosshair', anchor: 'p.display.crosshair.crosshair.stateTitle', perGame: false },
  scene: { page: 'games', perGame: true },
  profile: { page: 'games', anchor: 'games.profile', perGame: true },
  gate: { page: 'games', perGame: true },
  drivers: { page: 'doctor', perGame: false }, // the check runs when the page opens; its groups appear only after it
  'bypass-stopped': { page: 'games', perGame: true },
  'risky-skipped': { page: 'games', perGame: true },
  recap: { page: 'dashboard', anchor: 'recap.card', perGame: false },
  battery: { page: 'battery', perGame: false },
  'auto-backup': { page: 'settings', anchor: 'settings.autobackup', perGame: false }, // autobackup
  'kill-clip': { page: 'settings', anchor: 'cs2clips.card', perGame: false }, // cs2clips
  drift: { page: 'doctor', anchor: 'drift.card', perGame: false }, // drift
  'bypass-auto': { page: 'bypass', anchor: 'dashwarn.auto', perGame: false }, // dashwarn
  weekly: { page: 'dashboard', anchor: 'recap.week', perGame: false }, // weekly
  'shader-driver': { page: 'tools', anchor: 'p.devices.toolscleaner.tools.clean.junkTitle', perGame: false }, // shaderdriver: the note sits just above the junk card, which is always there
  crash: { page: 'sessions', perGame: false }, // crash: the click also names the session, which the page opens
  'shader-warmup': { page: 'sessions', perGame: false }, // warmup: the session gets the Warm-up chip in History
  'start-fail': { page: 'sessions', perGame: false }, // startfail: the click also names the session, which the page opens
  'discord-clips': { page: 'sessions', perGame: false }, // clips: the session gets the Discord Clips chip in History
}

export const NOTICE_ABOUT = Object.keys(TARGETS) as NoticeAbout[]

/** The page (and game, and element) a click on this notification opens. */
export function noticeTarget(about: NoticeAbout, gameId?: string): NoticeTarget {
  const t = TARGETS[about]
  return {
    page: t.page,
    ...(t.perGame && gameId ? { gameId } : {}),
    ...(t.anchor ? { anchor: t.anchor } : {})
  }
}
