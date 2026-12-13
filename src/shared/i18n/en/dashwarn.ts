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
    'The bypass starts when the program opens and stops about 30 seconds after it closed (a Roblox teleport does not stop it). A bypass you started yourself is never stopped.',
  'auto.roblox.title': 'Start for Roblox',
  'auto.roblox.desc': 'Roblox, its Microsoft Store version, and the Bloxstrap, Fishstrap, Voidstrap and Corestrap launchers.',
  'auto.discord.title': 'Start for Discord',
  'auto.discord.desc': 'Discord, Discord PTB and Discord Canary.',
  'auto.profile': 'Profile for {name}',
  'auto.profileDefault': 'Default: {profile}',
  'auto.profileDefaultMissing': 'Default: "{id}" (not added yet)',
  'auto.isOpen': '{name} is open.',
  'auto.isClosed': 'Waiting for {name} to open.',
  'auto.wait.no-profile': 'Nothing will start: there is no {name} profile. Add it on this page, or pick another profile (Advanced).',
  'auto.wait.no-helper': 'Nothing will start: set up the admin helper first (Settings).',
  'auto.wait.safe-mode': 'Safe mode: the bypass is never started or stopped.',
  'auto.runningFor': 'The bypass is running because {name} is open.',
  'auto.stopsAt': '{name} closed. The bypass stops at {time} unless it opens again.',
  'auto.signIn.title': 'Always, from Windows sign-in',
  'auto.signIn.desc': 'A separate choice, off unless you turned it on: Advanced › Zapret in the app › Start at sign-in.',
  'auto.signIn.on': 'On',
  'auto.signIn.off': 'Off',
  'auto.signIn.unknown': 'Could not read',
  'auto.saveRun': 'Save the automatic start',
  'auto.readFailed': 'Could not read the automatic start',
  'auto.brokenTitle': 'bypass-auto.json could not be read',
  'auto.reset': 'Keep a copy and start fresh',
  'auto.resetRun': 'Start the automatic start fresh',
  // src/main/bypass-auto/service.ts (notifications)
  'auto.notify.startedTitle': 'Bypass started because {name} opened',
  'auto.notify.startedBody': 'It stops by itself after {name} closes.',
  'auto.notify.stoppedTitle': 'Bypass stopped because {name} closed',
  'auto.notify.stoppedBody': 'It starts again the next time {name} opens.',
  'auto.notify.failedTitle': 'Bypass did not start for {name}',
  'auto.notify.stopFailedTitle': 'Bypass could not be stopped after {name} closed',
  // Doctor › data files
  'files.label': 'Bypass automatic start (Roblox, Discord)',
  'files.robloxOn': 'Roblox: on',
  'files.robloxOff': 'Roblox: off',
  'files.discordOn': 'Discord: on',
  'files.discordOff': 'Discord: off',
  // search
  'search.readyTitle': 'Readiness card (Got it)',
  'search.readyKw': 'almost ready, ready check, readiness, got it, hide, dismiss, warning, things to watch',
  'search.autoTitle': 'Start the bypass automatically',
  'search.autoKw': 'bypass, zapret, auto start, automatic, start with game, roblox, discord',
  'search.robloxKw': 'roblox, bloxstrap, fishstrap, voidstrap, corestrap, bypass auto start',
  'search.discordKw': 'discord, discord ptb, discord canary, bypass auto start'
} as const satisfies AreaCatalog
