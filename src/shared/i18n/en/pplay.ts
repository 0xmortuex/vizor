/** English texts of the "pplay" area: the page layout (2.4.43) on the Games, Network and Bypass pages. */
import type { AreaCatalog } from '../types'

export const pplay = {
  // Games
  'games.hero.label': 'Now playing',
  'games.hero.eyebrow': 'Now playing',
  'games.hero.none': 'No game running',
  'games.hero.noneText': 'Press Play on a game below, or start it the usual way.',
  'games.hero.running': '{name} is running',
  'games.hero.runningText': 'Open it below to boost it or change what Vizor does.',
  'games.hero.boosted': 'Boosted',
  'games.sec.list': 'Your games',
  'games.sec.listSub': 'Open a game for its boost, start choices and profile.',
  'games.opt.boost': 'Boost',
  'games.opt.boostSub': 'How far Vizor tunes this PC while the game runs.',
  'games.opt.start': 'When the game starts',
  'games.opt.startSub': 'Bypass and overlay, from the next start.',
  // planc step 3: the game page
  'games.openAria': 'Open {name}',
  'games.opt.this': 'This game',
  'games.opt.thisSub': 'Anti-cheat, crosshair and the rest, for this game only.',
  'games.opt.tweaksShow': 'Show switches',
  'games.opt.tweaksHide': 'Hide switches',

  // Network
  'net.sub': 'Fix a connection, check your ping and see your DNS.',
  'net.subAdv': 'Fix a connection, then dig into ping, DNS and reports.',
  'net.sec.status': 'Your connection',
  'net.sec.statusSub': 'Live ping and the DNS this PC uses.',
  'net.sec.play': 'While you play',
  'net.sec.playSub': 'Keep downloads from eating your ping.',
  'net.nav': 'Network tools',
  'net.view.ping.sub': 'Ping, jitter and loss, once per second while this is open.',
  'net.view.quality.sub': 'A rolling verdict on lag, jitter and loss.',
  'net.view.dns.sub': 'See, switch and compare DNS servers.',
  'net.view.doctor.sub': 'Read-only checks of router, internet, DNS and HTTPS.',
  'net.view.isp.sub': 'A dated report for your internet provider.',
  'net.view.wifi.sub': 'Signal, channel and crowding if you play on Wi-Fi.',

  // Bypass
  'bypass.sub': 'Zapret profiles that get Discord and Roblox through.',
  'bypass.hero.label': 'Bypass status',
  'bypass.hero.eyebrow': 'Selected profile',
  'bypass.hero.none': 'No profile yet',
  'bypass.sec.autoSub': 'Starts and stops the bypass with Roblox or Discord.',
  'bypass.sec.profiles': 'Profiles',
  'bypass.sec.profilesSub': 'The winws arguments each profile runs with.',
  'bypass.sec.zapretSub': 'Zapret files, hostlists and the sign-in start, inside Vizor.'
} as const satisfies AreaCatalog
