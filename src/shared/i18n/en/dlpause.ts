/** English texts of the "dlpause" area: "Pause downloads while I play" on the Network page (src/main/dlpause/). */
import type { AreaCatalog } from '../types'

export const dlpause = {
  'card.title': 'Pause downloads while I play',
  'card.switch': 'Limit downloads in every game',
  'card.desc':
    'Downloads running in the background can make your ping jump. While a game runs, Vizor slows Windows Update and Microsoft Store downloads to {n} KB/s, and puts the setting back exactly as it was when you stop playing. Steam and Epic are checked below; Vizor does not change their settings.',
  'card.loading': 'Reading the download settings…',
  'card.run': 'Saving "Pause downloads while I play"',
  // the state line
  'state.off': 'Off. Nothing is changed while you play.',
  'state.waiting': 'On. Vizor limits Windows downloads when a game starts.',
  'state.windowsOff': 'On, but Windows Update and Microsoft Store are not ticked, so Vizor changes nothing. Steam and Epic are only checked.',
  'state.active': 'Windows downloads are limited to {n} KB/s while {game} runs.',
  'state.applying': 'Limiting Windows downloads for {game}…',
  'state.alreadyLimited': 'Windows already has a download limit ({value}). Vizor leaves it as it is and changes nothing.',
  'state.unknownType': 'The Windows download limit holds a value Vizor does not recognise. Vizor leaves it as it is and changes nothing.',
  // the sources
  'src.heading': 'What to pause',
  'src.windows': 'Windows Update and Microsoft Store',
  'src.windowsDesc': 'Vizor limits their background downloads while you play. This needs the admin helper, and the change is listed in Doctor › History.',
  'src.steam': 'Steam',
  'src.steamDesc': "Vizor reads Steam's own setting and tells you what to do. It never changes Steam's files.",
  'src.epic': 'Epic Games Launcher',
  'src.epicDesc': 'Vizor reminds you how to pause Epic downloads. Epic has no supported way for another app to pause them.',
  // Steam
  'steam.allows':
    'Steam is set to keep downloading while you play. In Steam, open Settings › Downloads and turn off "Allow downloads during gameplay". Steam then pauses its downloads while a Steam game runs.',
  'steam.pauses':
    'Steam pauses its own downloads while a game from Steam runs ("Allow downloads during gameplay" is off). For a game you start outside Steam, pause the download on Steam\'s Downloads page.',
  'steam.unknown': "Vizor could not read Steam's download setting: {error}",
  'steam.notInstalled': 'Steam is not installed.',
  'steam.running': 'Steam is running now.',
  'steam.open': 'Open Steam downloads',
  'steam.openRun': 'Opening Steam downloads',
  // Epic
  'epic.advice': "Before you play, pause downloads in the Epic Games Launcher's Downloads list, or set a download speed limit in its Settings.",
  'epic.notInstalled': 'The Epic Games Launcher is not installed.',
  'epic.running': 'The Epic Games Launcher is running now.',
  // the admin helper
  'helper.title': 'Needs the admin helper',
  'helper.text': "Changing Windows' download limit needs administrator rights. Set up the admin helper once in Settings; Vizor then makes this change without asking each time.",
  'helper.setUp': 'Set up the admin helper',
  // Advanced
  'adv.heading': 'What Vizor changes',
  'adv.what':
    'One Windows setting: the Delivery Optimization policy "Maximum Background Download Bandwidth (in KB/s)". Vizor only sets it when there is no limit (not set, or 0), and puts back exactly what it found: the old value, or no value and no key if there was none.',
  'adv.now': 'Now: {value}',
  'adv.unreadable': 'Could not read it: {error}',
  'adv.foreground': 'Downloads you start yourself (in the Microsoft Store, for example) are not limited. Microsoft does not say how quickly a download that is already running follows a new limit.',
  'adv.home': 'This PC runs Windows Home. Microsoft documents this setting for Pro, Enterprise and Education, so Windows Home may ignore it.',
  'adv.notPause':
    'Why not pause Windows Update itself? Its pause button keeps its dates in places Microsoft does not document, and pausing it at every game can make Windows ask you to install updates before it lets you pause again. A metered connection is not used either: it also changes how other apps behave.',
  'adv.history': 'Open Doctor › History',
  'adv.crash': 'If Vizor stops while the limit is on, it puts the setting back the next time it starts.',
  // Debug
  'debug.log': 'Log',
  'debug.empty': 'Nothing yet.',
  'debug.raw': 'Raw state',
  'event.applied': 'Limit set',
  'event.restored': 'Put back',
  'event.recovered': 'Put back after Vizor stopped',
  'event.already-limited': 'Left alone: a limit was already set',
  'event.unknown-type': 'Left alone: unknown value type',
  'event.apply-failed': 'Could not set the limit',
  'event.restore-failed': 'Could not put it back',
  'event.changed-since': 'Left alone: changed by something else',
  'event.already-back': 'Already as it was',
  // the values in words (the change journal's before / after use these)
  'value.absent': 'not set (no limit)',
  'value.zero': '0 (no limit)',
  'value.kbps': '{n} KB/s',
  'value.other': 'a value of another type',
  'journal.what': 'Limited Windows background downloads to {n} KB/s while {game} runs',
  'note.alreadyBack': 'It was already as it was before.',
  'note.recovered': 'Put back when Vizor started again.',
  // errors
  'err.broken': 'dlpause.json could not be read: {error}',
  'err.verify': 'Windows did not keep the limit; the setting is now {now}.',
  'err.verifyBack': 'The setting did not go back: it is {now}, and it should be {before}.',
  'err.apply': 'Pause downloads while I play: could not limit Windows downloads for {game}: {error}',
  'err.restore': 'Pause downloads while I play: could not put the Windows download limit back: {error}. You can undo it in Doctor › History.',
  'err.changedSince': 'Something else changed the Windows download limit to {now} while you played, so Vizor left it as it is (it was {before} before).',
  'err.safeMode': 'Safe mode does not open other programs.',
  'broken.title': 'The settings of this feature could not be read: {error}',
  'broken.reset': 'Keep a copy and start fresh',
  'broken.resetRun': 'Starting fresh',
  // Doctor > data files
  'files.label': 'Pause downloads while I play',
  'files.on': 'Switched on.',
  'files.off': 'Switched off.',
  'files.active': 'The download limit is on now (for {game}).',
  // the game recap
  'recap.busy': 'Your ping spiked while your connection was busy.',
  'recap.ping': 'Your ping spiked during this game.',
  'recap.why': 'A download running in the background (Windows Update, Steam or Epic) is a common cause. Windows does not say which program used the network, so this is a suggestion, not a finding.',
  'recap.turnOn': 'Pause downloads while I play',
  'recap.turnOnRun': 'Turning on "Pause downloads while I play"',
  'recap.done': 'On. Vizor limits Windows downloads in your next game.',
  'recap.open': 'Details on the Network page',
  // search
  'search.title': 'Pause downloads while I play',
  'search.kw': 'download, downloads, pause, windows update, delivery optimization, steam, epic, bandwidth, ping spike, lag, background, update'
} as const satisfies AreaCatalog
