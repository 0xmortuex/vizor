/** English texts of the "cs2clips" area: Settings › CS2 kill clips, the clip toast and the recap's kill clips (src/shared/cs2clips.ts, src/main/cs2clips/). */
import type { AreaCatalog } from '../types'

export const cs2clips = {
  title: 'CS2 kill clips',
  intro:
    'When you get a kill in Counter-Strike 2, Vizor waits a moment and has OBS save its replay buffer. CS2 tells Vizor about your kills through Valve’s official Game State Integration: a small settings file in CS2’s folder. Nothing is injected into the game and its memory is never read.',
  'chip.on': 'On',
  'chip.off': 'Off',

  'enable.title': 'Clip my kills',
  'enable.desc': 'Only your own kills count, not the players you watch after you die.',

  'status.title': 'What is needed',
  'status.cfgPresent': 'CS2’s settings file is installed.',
  'status.cfgAbsent': 'CS2’s settings file is not installed.',
  'status.cfgChanged': 'A file called {name} is in CS2’s folder, but Vizor did not write it (or it was changed). Vizor leaves it alone.',
  'status.noCs2': 'CS2 was not found in your Steam libraries.',
  'status.findError': 'Vizor could not look for CS2: {error}',
  'status.obsConnected': 'OBS is connected and its replay buffer is running.',
  'status.obsReplayOff': 'OBS is connected, but its replay buffer is not running. Start it in OBS (Start Replay Buffer).',
  'status.obsReplayNone': 'OBS is connected, but its replay buffer is switched off in OBS › Settings › Output.',
  'status.obsNotConnected': 'OBS is not connected. Connect it in Settings › OBS Studio.',
  'status.seen': 'CS2 last sent its game state at {time}.',
  'status.notSeen': 'CS2 has not sent anything since Vizor started. Start (or restart) CS2 after installing the file.',
  'status.listening': 'Listening on 127.0.0.1:{port} (this PC only).',
  'status.pending': { one: '{count} kill waits for the clip…', other: '{count} kills wait for the clip…' },

  install: 'Install CS2 file',
  reinstall: 'Install again',
  installRun: 'Installing the CS2 settings file',
  installDone: 'Installed. Restart CS2 once so it reads the file.',
  remove: 'Remove CS2 file',
  removeRun: 'Removing the CS2 settings file',
  removeDone: 'Removed. Vizor deleted only the file it wrote.',
  refresh: 'Look for CS2 again',
  refreshRun: 'Looking for CS2',
  restartNote: 'CS2 reads the file when it starts: restart CS2 once after installing.',

  'delay.title': 'Wait after a kill',
  'delay.desc': 'The clip is saved this long after your last kill, so the moment after it is in the clip too. Kills inside this wait make one clip.',
  'delay.label': 'Wait after a kill',
  'delay.seconds': { one: '{count} second', other: '{count} seconds' },
  'delay.run': 'Saving the wait',
  'multi.title': 'Only multi-kills',
  'multi.desc': 'Save a clip only for two kills or more inside the wait.',
  'multi.run': 'Saving the choice',
  'enable.run': 'Saving the CS2 clip switch',

  'recent.title': 'Latest kill clips',
  'recent.none': 'No kill clips yet.',
  'recent.kills': { one: '{count} kill', other: '{count} kills' },
  'recent.noFile': 'OBS did not name the file',
  show: 'Show in folder',
  showAria: 'Show the clip of {when} in its folder',
  showRun: 'Opening the clip’s folder',

  safeMode: 'Safe mode: the CS2 file is kept in memory, no port is opened and a fake CS2 sends the kills you ask for.',
  'test.one': 'Send a test kill',
  'test.two': 'Send a double kill',
  'test.run': 'Sending a test kill',

  'toast.title': { one: 'CS2 clip saved: {count} kill', other: 'CS2 clip saved: {count} kills' },
  'toast.body': 'OBS saved the replay buffer on {map}.',

  'recap.title': 'CS2 kill clips',
  'recap.list': { one: '{count} kill clip', other: '{count} kill clips' },

  brokenTitle: 'cs2clips.json cannot be read',
  reset: 'Keep a copy and start fresh',
  resetRun: 'Starting CS2 clips fresh',

  'debug.title': 'Debug',
  'debug.cfgPath': 'cfg file',
  'debug.port': 'port',
  'debug.lastSeen': 'last post',

  'err.broken': 'cs2clips.json cannot be read, so nothing can be changed: {error}',
  'err.find': 'Vizor could not look for CS2: {error}',
  'err.noCs2': 'CS2 was not found in your Steam libraries, so the file has nowhere to go. Install CS2 through Steam, then click “Look for CS2 again”.',
  'err.notOurs': 'A file is already at {path} and Vizor did not write it. Vizor does not overwrite it; remove or rename it yourself if you want Vizor’s.',
  'err.changed': 'The file at {path} was changed after Vizor wrote it, so Vizor does not delete it. Delete it yourself if you no longer want it.',
  'err.nothingInstalled': 'Vizor has not installed a CS2 file, so there is nothing to remove.',
  'err.listen': 'Vizor could not listen on port {port}: {error}. Remove the CS2 file and install it again to pick another port.',
  'err.saveFailed': { one: 'The CS2 clip of {count} kill was not saved: {error}', other: 'The CS2 clip of {count} kills was not saved: {error}' },
  'err.noteFailed': 'OBS saved the CS2 clip, but Vizor could not note it in cs2clips.json: {error}',
  'err.noClip': 'This clip is no longer in the list.',
  'err.noPath': 'OBS did not say where it saved this clip.',
  'err.safeOnly': 'Test kills exist only in safe mode.',
  'err.notListening': 'Turn on “Clip my kills” and install the CS2 file first.',

  'files.label': 'CS2 kill clips (Settings)',
  'files.summary': { one: '{count} kill clip saved', other: '{count} kill clips saved' },
  'files.on': 'on',
  'files.off': 'off',

  'search.card': 'CS2 kill clips',
  'search.delay': 'Wait after a CS2 kill',
  'search.multi': 'Only CS2 multi-kills',
  'search.kw': 'cs2, counter-strike, csgo, kill, kills, clip, clips, highlight, multi-kill, frag, gsi, game state integration, obs, replay buffer'
} as const satisfies AreaCatalog
