/** English texts of the "cpulimit" area: "Keep background apps light while playing" on the Boost page (src/main/cpulimit/). */
import type { AreaCatalog } from '../types'

export const cpulimit = {
  'card.heading': 'Background apps',
  'card.switch': 'Keep background apps light while playing',
  'card.desc':
    'While a game runs, Vizor holds the programs below to a small share of the processor (browsers at {percent}% to start with), so they can not take it from your game. They keep running. The limit comes off as soon as you stop playing.',
  'card.loading': 'Reading the list…',
  'card.run': 'Saving "Keep background apps light"',
  'card.list': 'Kept light: {list}',
  // the state line
  'state.off': 'Off. Background programs run as usual while you play.',
  'state.empty': 'On, but no program is listed, so nothing is limited. Add one under Advanced.',
  'state.waiting': { one: 'On. Vizor limits {count} program when a game starts.', other: 'On. Vizor limits {count} programs when a game starts.' },
  'state.trouble': 'Not fully limited: {list}. Switch to Advanced to see why.',
  'state.active': { one: 'While {game} runs: {count} background process is limited.', other: 'While {game} runs: {count} background processes are limited.' },
  // the list (Advanced)
  'app.heading': 'Programs and their limit (share of the whole processor)',
  'app.add': 'Add a program',
  'app.empty': 'No programs yet.',
  'app.remove': 'Remove {exe}',
  'app.percentAria': 'Limit for {exe} in percent, {min} to {max}',
  'app.pickerTitle': 'Keep a program light while playing',
  // per program while a game runs
  'status.capped': { one: '{count} process limited to {percent}%.', other: '{count} processes limited to {percent}%.' },
  'status.ownJobs': {
    one: '{count} of them was already grouped by the program itself, so it has a limit of its own.',
    other: '{count} of them were already grouped by the program itself, so each has a limit of its own.'
  },
  'status.viaHelper': { one: '{count} of them through the admin helper.', other: '{count} of them through the admin helper.' },
  'status.needsAdmin': { one: '{count} process runs as administrator and could not be limited.', other: '{count} processes run as administrator and could not be limited.' },
  'status.otherJob': { one: '{count} process is locked by the program itself and could not be limited.', other: '{count} processes are locked by the program itself and could not be limited.' },
  'status.error': { one: '{count} process could not be limited (Windows error {code}).', other: '{count} processes could not be limited (Windows error {code}).' },
  'chip.capped': 'Limited',
  'chip.partly': 'Partly limited',
  'chip.notCapped': 'Not limited',
  'chip.leftAlone': 'Left alone',
  'chip.notRunning': 'Not running',
  // never limited
  'refuse.protected': '{exe} is part of Windows, Vizor, the sound system or an anti-cheat, so Vizor never limits it.',
  'refuse.game': '{exe} is one of your games, so Vizor never limits it.',
  'refuse.never-touch': '{exe} is on your "Never touch" list, so Vizor does not limit it.',
  'refuse.starts-game': '{exe} started the game that is running, so limiting it could slow the game down. Vizor leaves it alone this time.',
  // what failed, per program
  'fail.needsAdmin': '{exe} runs as administrator, so Vizor can not limit it. Set up the admin helper in Settings to limit it too.',
  'fail.needsAdminHelper': '{exe} runs as administrator and the admin helper could not limit it either.',
  'fail.otherJob': '{exe} keeps some of its processes in a group of its own that Windows does not let Vizor add a limit to. Those run without a limit.',
  'fail.error': '{exe} could not be limited (Windows error {code}).',
  'fail.setup': '{exe} could not be limited: {error}',
  'fail.helperError': 'the admin helper said: {error}',
  'err.broken': 'cpulimit.json could not be read: {error}',
  'err.duplicate': '{exe} is on the list twice.',
  'err.guard':
    'Keep background apps light: nothing was limited, because the small guard process that takes the limit off if Vizor stops unexpectedly could not start: {error}',
  'err.gameJoined':
    'A process of your game was started by {exe}, so Vizor took the limit off {exe} at once, to keep the game at full speed. It stays off until the game closes.',
  'err.lift': 'Keep background apps light: a limit could not be taken off: {error}. Restarting that program removes it.',
  'err.guardLost': 'Keep background apps light: the guard process stopped ({error}), so Vizor took every limit off. They come back at your next game.',
  'stopped.lifted': 'Vizor stopped while {game} was running with background programs limited. The guard process took the limits off, so everything runs normally.',
  'stopped.unknown':
    'Vizor stopped while {game} was running with background programs limited, and it is not certain the limits came off. If a browser or another listed program still feels slow, close and reopen it.',
  'log.capped': { one: '{count} process limited to {percent}%', other: '{count} processes limited to {percent}%' },
  // how it works (Advanced)
  'adv.heading': 'How it works',
  'adv.what':
    'Vizor puts each listed program, and the processes it starts, into a Windows job with a hard processor limit. The percentage is a share of the whole processor (all cores). Programs that start during the game are added within a few seconds.',
  'adv.never':
    'Never limited: your game and everything it started, the program that started it, the games in your library, Vizor, Windows itself, the sound engine, the voice engine, anti-cheat programs and your "Never touch" list.',
  'adv.otherJobs':
    'Browsers group their tabs themselves. Those processes get a limit of their own with the same percentage. When a program does not allow even that, the program is shown as partly limited, with the reason.',
  'adv.admin': 'Programs that run as administrator can only be limited through the admin helper. Without it they are listed as not limited.',
  'adv.crash':
    'If Vizor stops unexpectedly, a small guard process takes every limit off, because Windows would otherwise keep it until the program is restarted. Vizor never ends a program. Only "End process tree" on Vizor in Task Manager also ends the guard.',
  // debug
  'debug.log': 'Log',
  'debug.empty': 'Nothing yet.',
  'debug.raw': 'Raw state',
  'event.capped': 'Limited',
  'event.failed': 'Could not limit',
  'event.refused': 'Left alone',
  'event.lifted': 'Limits off',
  'event.lift-failed': 'Limit could not be taken off',
  'event.game-joined': 'Game process inside a limit, limit taken off',
  'event.guard-lost': 'Guard stopped, limits taken off',
  'event.stopped-while-on': 'Vizor had stopped while limits were on',
  'broken.title': "This feature's settings could not be read: {error}",
  'broken.reset': 'Keep a copy and start fresh',
  'broken.resetRun': 'Starting fresh',
  'files.label': 'Keep background apps light while playing',
  'files.on': { one: 'On, {count} program.', other: 'On, {count} programs.' },
  'files.off': { one: 'Off ({count} program listed).', other: 'Off ({count} programs listed).' },
  'files.active': 'Limits are on now (for {game}).',
  'search.title': 'Keep background apps light while playing',
  'search.apps': 'Programs kept light while playing',
  'search.kw': 'cpu, processor, limit, cap, throttle, background, browser, chrome, edge, firefox, discord, encoder, light, slow down, job'
} as const satisfies AreaCatalog
