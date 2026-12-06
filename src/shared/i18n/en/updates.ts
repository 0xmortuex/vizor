/** English texts of the "updates" area: updates and "What's new" (src/shared/updates.ts, src/main/updates/, pages/updates/). */
import type { AreaCatalog } from '../types'

export const updates = {
  'card.title': 'Updates',
  'card.current': 'You have version {version}.',

  'phase.safeMode': 'Safe mode does not look for updates and installs nothing.',
  'phase.notPackaged': 'Updates work only in the installed app.',
  'phase.idle': 'Not checked yet since Vizor started.',
  'phase.checking': 'Looking for an update...',
  'phase.downloading': 'Downloading version {version} in the background: {percent}',
  'phase.current': 'You have the newest version.',
  'phase.readyTitle': 'Update ready — restart to install',
  'phase.readyText': 'Version {version} is downloaded and checked. Windows asks for admin permission once; Vizor closes, updates and starts again.',

  'error.title': 'The update did not work',
  'error.kind.offline': 'No internet connection, or GitHub could not be reached. Check your connection and try again.',
  'error.kind.rate-limit': 'GitHub is limiting requests right now. Try again in an hour.',
  'error.kind.checksum': 'The downloaded installer did not match its published checksum, so it was not installed. Try again later.',
  'error.kind.signature': 'The downloaded installer is not signed by the publisher of Vizor, so it was not installed.',
  'error.kind.no-release': 'GitHub has no release for this update channel yet.',
  'error.kind.install': 'The installer could not be started. You can download it from the releases page on GitHub instead.',
  'error.kind.other': 'The updater reported a problem:',
  'error.when': 'At {time}.',
  'error.safeMode': 'Safe mode does not contact the network or install anything.',
  'error.notPackaged': 'Updates work only in the installed app, not in a development run.',
  'error.notReady': 'No downloaded update is ready to install.',
  'error.installNotStarted': 'The update installer could not be started.',

  'button.check': 'Check for updates',
  'button.install': 'Restart to install',
  'button.changes': 'See all changes',
  'run.check': 'Check for updates',
  'run.install': 'Install the update',
  'run.save': 'Save the update settings',

  'auto.title': 'Check automatically',
  'auto.desc': 'Look for an update each time Vizor starts and download it in the background. Nothing is installed until you click Restart to install.',
  'channel.title': 'Update channel',
  'channel.desc': 'Beta also offers test versions before they are released to everyone.',
  'channel.stable': 'Stable',
  'channel.beta': 'Beta',

  'debug.phase': 'Updater state',
  'debug.lastCheck': 'Last check',
  'debug.never': 'Never',
  'debug.feed': 'Feed',
  'debug.errorCode': 'Error code',
  'debug.errorRaw': 'Raw error',
  'debug.none': 'None',

  'broken.title': 'updates.json could not be read',
  'broken.reset': 'Keep a copy and start fresh',
  'broken.resetRun': 'Reset updates.json',
  'broken.resetDone': 'A copy was kept and the update settings start fresh.',

  'changes.title': 'All changes',
  'changes.close': 'Close',
  'changes.version': 'Version {version}',
  'changes.versionDate': 'Version {version}, {date}',
  'changes.empty': 'No release notes are bundled with this version.',

  'whatsNew.title': "What's new in Vizor {version}",
  'whatsNew.dismiss': 'Dismiss',
  'whatsNew.dismissLabel': "Dismiss what's new in version {version}",
  'whatsNew.dismissRun': "Dismiss what's new",
  'whatsNew.seeAll': 'See all changes',
  'whatsNew.missing': 'This version has no entry in the changelog.',

  'search.updates': 'Updates',
  'search.check': 'Check for updates',
  'search.auto': 'Check for updates automatically',
  'search.channel': 'Update channel',
  'kw.updates': "update, updates, new version, upgrade, download, install, version, release notes, changelog, what's new",
  'kw.check': 'check for updates, update now, new version, upgrade',
  'kw.auto': 'automatic updates, auto update, check at start, turn off updates',
  'kw.channel': 'beta, stable, channel, pre-release, test version',

  'doctor.label': "Updates: automatic checking and the What's new card",
  'doctor.autoOn': 'Checks automatically',
  'doctor.autoOff': 'Automatic checking is off',
  'doctor.channel': 'Channel: {channel}'
} as const satisfies AreaCatalog
