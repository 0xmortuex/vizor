/** English texts of the "dashwarn" area: the readiness card's "Got it" (Dashboard) and the bypass auto start for Roblox / Discord (Bypass page). */
import type { AreaCatalog } from '../types'

export const dashwarn = {
  // components/ReadyHide.tsx
  'ready.gotIt': 'Got it',
  'ready.gotItHint': 'Hide this until something new or worse turns up. The Doctor still lists everything.',
  'ready.gotItWait': 'Still reading the checks. One moment.',
  'ready.hideRun': 'Hide the readiness card',
  'ready.folded': { zero: 'Readiness: nothing to watch', one: 'Readiness: 1 thing to watch', other: 'Readiness: {count} things to watch' },
  'ready.show': 'Show',
  'ready.showAria': 'Show the readiness card',
  // pages/bypass-auto/BypassAutoCard.tsx
  'auto.title': 'Start automatically',
  'auto.intro':
    'The bypass starts when Roblox or Discord opens and stops about 30 seconds after both have closed (a Roblox teleport does not stop it). A bypass you started yourself is never stopped.',
  'auto.both.title': 'Start for Roblox and Discord',
  'auto.both.desc':
    'Roblox (also its Microsoft Store version and the Bloxstrap, Fishstrap, Voidstrap and Corestrap launchers) or Discord (also PTB and Canary): whichever opens first. One profile serves both.',
  'auto.profile': 'Profile',
  'auto.profileDefault': '{profile} (default)',
  'auto.profileDefaultMissing': '{profile} (default, not added yet)',
  'auto.isOpen': '{name} is open.',
  'auto.bothOpen': 'Roblox and Discord are open.',
  'auto.isClosed': 'Waiting for Roblox or Discord to open.',
  'auto.wait.no-profile': 'Nothing will start: the {profile} profile is missing. Add it on this page, or pick another profile (Advanced).',
  'auto.wait.no-helper': 'Nothing will start: set up the admin helper first (Settings).',
  'auto.wait.no-zapret': 'Nothing will start: the Zapret files are missing. Download Zapret on this page first.',
  'auto.wait.safe-mode': 'Safe mode: the bypass is never started or stopped.',
  'auto.runningFor': 'The bypass is running because {name} is open.',
  'auto.runningForBoth': 'The bypass is running because Roblox and Discord are open.',
  'auto.stopsAt': 'Roblox and Discord are closed. The bypass stops at {time} unless one of them opens again.',
  'auto.sites': 'Site list: Roblox {roblox}/{robloxAll} · Discord {discord}/{discordAll} covered',
  'auto.sitesMissing': 'Not in the list: {hosts}. To add them, turn on Advanced and open Zapret in the app › Hostlists below.',
  'auto.sitesNone': 'Site list: this profile uses no list in Vizor\'s Zapret folder.',
  'auto.sitesFailed': 'Could not read the site list: {error}',
  'auto.signIn.title': 'Always, from Windows sign-in',
  'auto.signIn.desc': 'A separate choice, off unless you turned it on. To change it, turn on Advanced and open Zapret in the app › Start at sign-in.',
  'auto.signIn.on': 'On',
  'auto.signIn.off': 'Off',
  'auto.signIn.blocked': 'On, but needs a repair',
  'auto.signIn.unknown': 'Could not read',
  'auto.saveRun': 'Save the automatic start',
  'auto.readFailed': 'Could not read the automatic start',
  'auto.brokenTitle': 'bypass-auto.json could not be read',
  'auto.reset': 'Keep a copy and start fresh',
  'auto.resetRun': 'Start the automatic start fresh',
  // src/main/bypass-auto/service.ts (notifications)
  'auto.notify.startedTitle': 'Bypass started because {name} opened',
  'auto.notify.startedBody': 'It stops by itself after Roblox and Discord have both closed.',
  'auto.notify.stoppedTitle': 'Bypass stopped: Roblox and Discord are closed',
  'auto.notify.stoppedBody': 'It starts again the next time Roblox or Discord opens.',
  'auto.notify.failedTitle': 'Bypass did not start for {name}',
  'auto.notify.stopFailedTitle': 'Bypass could not be stopped after Roblox and Discord closed',
  // Doctor › data files
  'files.label': 'Bypass automatic start (Roblox and Discord)',
  'files.on': 'Start for Roblox and Discord: on',
  'files.off': 'Start for Roblox and Discord: off',
  // search
  'search.readyTitle': 'Readiness card (Got it)',
  'search.readyKw': 'almost ready, ready check, readiness, got it, hide, dismiss, warning, things to watch',
  'search.autoTitle': 'Start the bypass automatically',
  'search.autoKw': 'bypass, zapret, auto start, automatic, start with game, roblox, discord',
  'search.bothKw': 'roblox, bloxstrap, fishstrap, voidstrap, corestrap, discord, discord ptb, discord canary, bypass auto start'
} as const satisfies AreaCatalog
