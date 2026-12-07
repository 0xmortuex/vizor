/** English texts of the "dnd" area: "Quiet while I play" in Settings > Notifications (src/main/quiet-play.ts). */
import type { AreaCatalog } from '../types'

export const dnd = {
  'card.heading': 'While you play',
  'card.quiet': 'Quiet while I play',
  'card.quietDesc': "While a game runs, Vizor's notifications wait in the bell instead of popping up. When you close your last game, one notification tells you how many came in.",
  'card.always': 'Always shown, also while you play: {list}.',
  'card.windows': 'Windows can also silence other apps while you play. In Windows Settings › System › Notifications, open "Turn on do not disturb automatically" and tick "When playing a game". Vizor does not switch Windows\' Do Not Disturb for you: Windows has no supported way for an app to turn it on and off.',
  'card.openWindows': 'Open Windows notification settings',
  'card.openWindowsRun': 'Open Windows notification settings',
  // the summary toast when the last game closes
  'summary.title': { one: 'While you played: {count} notice', other: 'While you played: {count} notices' },
  'summary.body': 'Click to read them in the bell in Vizor.',
  // search
  'search.title': 'Quiet while I play',
  'search.kw': 'quiet, do not disturb, dnd, focus, silence, mute notifications, while playing, game, toast, popup'
} as const satisfies AreaCatalog
