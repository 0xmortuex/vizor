/** English texts of the "limiter" area: the loudness spike limiter and the max volume cap (src/main/limiter/). */
import type { AreaCatalog } from '../types'

export const limiter = {
  'card.title': 'Loudness limiter',
  'card.switch': 'Turn down sudden loud sounds',
  'card.desc':
    'When a game or another app suddenly gets very loud (an explosion, a loud ad, someone shouting), Vizor turns that app down quickly and brings it back smoothly. It never turns anything above your own level, and your own volume changes always win.',
  'card.loading': 'Reading the limiter settings…',
  'card.run': 'Saving the loudness limiter',
  'card.safeMode': 'Safe mode: these are sample apps; nothing on this PC is read or changed.',
  'card.honest':
    'How it works: Vizor turns the app volume down as soon as it hears the spike. It is not a true limiter inside the sound, so the first 50 to 100 ms of a spike still get through.',
  'broken.title': 'The limiter settings file cannot be read: {error}',
  'broken.reset': 'Keep a copy and start fresh',
  'broken.resetRun': 'Starting the limiter settings fresh',
  // the state line
  'state.off': 'Off. Vizor does not change any app volume.',
  'state.problem': 'On, but the sound levels cannot be read right now.',
  'state.reducing': 'Turning {app} down by {db} dB.',
  'state.noneChosen': 'On, but no app is chosen, so nothing is turned down.',
  'state.watchingAll': 'On. Vizor is listening to every app.',
  'state.watchingChosen': { one: 'On. Vizor is listening to {count} chosen app.', other: 'On. Vizor is listening to {count} chosen apps.' },
  db: '{db} dB',
  // the sliders
  'strength.label': 'Strength',
  'strength.value': 'up to {db} dB quieter',
  'strength.gentle': 'Gentle',
  'strength.strong': 'Strong',
  'apps.label': 'Which apps',
  'apps.all': 'All apps',
  'apps.chosen': 'Chosen apps',
  'apps.pick': 'Apps to turn down',
  'apps.none': 'No app is making sound right now.',
  'apps.turnOn': 'Turn the limiter on to see the apps that are making sound.',
  'threshold.label': 'Threshold',
  'threshold.value': '{db} dBFS peak',
  'threshold.early': 'Reacts early',
  'threshold.late': 'Only very loud',
  'release.label': 'Back to normal in',
  'release.value': '{s} s',
  // the apps now
  'now.title': 'Apps now',
  'now.empty': 'No app is making sound right now.',
  'now.app': 'App',
  'now.level': 'Your level',
  'now.peak': 'Peak',
  'now.down': 'Turned down',
  'now.silent': 'silent',
  // the max volume cap
  'cap.switch': 'Max volume cap',
  'cap.desc': 'The Windows master volume never goes above this level. Your level comes back when the cap is turned off or Vizor quits.',
  'cap.label': 'Highest master volume',
  'cap.master': 'Master volume now: {percent}.',
  'cap.masterUnknown': 'The master volume is shown while the limiter or the cap is on.',
  'cap.held': 'Capped; your level is {user}.',
  'debug.raw': 'Raw state',
  // start-up after a crash
  recovered: { one: 'Vizor put back {count} app volume that the limiter had turned down when Vizor last stopped.', other: 'Vizor put back {count} app volumes that the limiter had turned down when Vizor last stopped.' },
  recoveredMaster: {
    one: 'Vizor put back the master volume and {count} app volume that the limiter had lowered when Vizor last stopped.',
    other: 'Vizor put back the master volume and {count} app volumes that the limiter had lowered when Vizor last stopped.'
  },
  // errors
  'err.badAnswer': 'The volume reader gave an answer Vizor does not understand ({error}).',
  'err.windowsOnly': 'The loudness limiter works on Windows only.',
  'err.readerStopped': 'The volume reader stopped ({why}). Vizor starts it again on the next reading.',
  'err.noAnswer': 'The volume reader did not answer "{what}" within {ms} ms.',
  'err.restore': 'Some volumes could not be put back: {problems}',
  'err.recover': 'Volumes the limiter turned down before Vizor last stopped could not be put back: {problems}',
  'err.master': 'The master volume could not be changed: {error}',
  'err.tick': 'The loudness limiter cannot read or change the volumes: {error}',
  // the data file (Doctor)
  'files.label': 'Loudness limiter',
  'files.on': 'The limiter is on.',
  'files.off': 'The limiter is off.',
  'files.cap': 'Max volume cap at {percent}%.',
  'files.held': { one: '{count} app volume to put back.', other: '{count} app volumes to put back.' },
  // search
  'search.card': 'Loudness limiter',
  'search.switch': 'Turn down sudden loud sounds',
  'search.strength': 'Limiter strength',
  'search.apps': 'Limiter apps',
  'search.threshold': 'Limiter threshold',
  'search.release': 'Limiter release time',
  'search.cap': 'Max volume cap',
  'search.kw': 'limiter, loudness, loud, spike, explosion, volume, ear, protect, normalize, compressor, quiet, ads, screaming',
  'search.kwCap': 'max volume, volume cap, master volume, limit volume, ceiling, loudest, ear'
} as const satisfies AreaCatalog
