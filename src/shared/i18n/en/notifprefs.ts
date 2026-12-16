/** English texts of the "notifprefs" area: which Windows notifications Vizor shows (Settings > Notifications; src/shared/notice-prefs.ts). */
import type { AreaCatalog } from '../types'

export const notifprefs = {
  // the card (Settings, Basic)
  'card.title': 'Notifications',
  'card.intro': 'Choose which Windows notifications Vizor shows.',
  'card.bell': 'Notifications you turn off here still go to the bell at the top of Vizor, so nothing is lost.',
  'card.all': 'Show Windows notifications',
  'card.allDesc': 'Off: Vizor shows none of them. The switches below keep their settings for when you turn this on again.',
  'card.allOff': 'Windows notifications are off. Everything still goes to the bell.',
  'card.save': 'Save notification settings',
  'card.example': 'Show an example',
  'card.exampleAria': 'Show an example: {kind}',
  'card.exampleRun': 'Show an example notification',
  'card.exampleDone': 'Example shown. Look at the corner of your screen.',
  'card.lost': "Off: you won't be told when {what}.",
  'card.kindId': 'kind id: {id}',
  'card.safeModeNote': 'Safe mode shows no Windows notifications, so the examples are turned off.',
  'safeMode': 'Safe mode shows no Windows notifications, so no example was shown.',
  // groups
  'group.games': 'Games',
  'group.display': 'Display',
  'group.network': 'Network and bypass',
  'group.anticheat': 'Anti-cheat',
  'group.devices': 'Devices and health',
  // one switch per kind: title, one plain line
  'kind.boost-ready.title': 'Boost ready',
  'kind.boost-ready.desc': 'A game started and its boost waits for you to press Apply.',
  'kind.profile.title': 'Game profile applied',
  'kind.profile.desc': 'A game started and Vizor applied its game profile.',
  'kind.scene.title': 'Scene applied',
  'kind.scene.desc': 'A game started and Vizor applied its scene.',
  'kind.weak-game.title': 'Game recognised by a shared name',
  'kind.weak-game.desc': 'A program with a name other games use too was counted as your game.',
  'kind.recap.title': 'Game recap',
  'kind.recap.desc': 'After a game: how it went, in a few numbers.',
  'kind.refresh-failed.title': 'Refresh rate not changed',
  'kind.refresh-failed.desc': "The game's screen refresh rate could not be set.",
  'kind.crosshair-failed.title': 'Crosshair not shown',
  'kind.crosshair-failed.desc': 'The crosshair could not be shown when a game started or from its hotkey.',
  'kind.bypass-failed.title': 'Bypass did not start',
  'kind.bypass-failed.desc': 'The bypass could not be started for a game.',
  'kind.bypass-failed.lost': 'the bypass did not start, so blocked sites and servers stay blocked',
  'kind.bypass-stopped.title': 'Bypass stopped before a game',
  'kind.bypass-stopped.desc': "Vizor stopped the bypass because a game's anti-cheat does not allow it.",
  'kind.bypass-stopped.lost': "Vizor stopped the bypass for a game's anti-cheat",
  'kind.gate.title': 'Anti-cheat warning',
  'kind.gate.desc': 'A game with an anti-cheat started and Vizor skipped or warned about something it would do.',
  'kind.gate.lost': 'Vizor skips or warns about something because of a game\'s anti-cheat',
  'kind.risky-skipped.title': 'Risky actions skipped',
  'kind.risky-skipped.desc': 'You chose to skip risky actions for this game session.',
  'kind.drivers.title': 'Drivers worth a look',
  'kind.drivers.desc': "Drivers that a game's kernel anti-cheat may object to were found.",
  'kind.battery.title': 'Battery low',
  'kind.battery.desc': "A wireless device's battery is low (or full, if you turned that on in Battery).",
  'kind.auto-backup.title': 'Automatic backup failed',
  'kind.auto-backup.desc': 'An automatic settings backup could not be made, or a damaged file was left out of it.',
  'kind.kill-clip.title': 'CS2 kill clip saved', // cs2clips
  'kind.kill-clip.desc': 'OBS saved a clip of your own CS2 kill (Settings › CS2 kill clips).', // cs2clips
  'kind.drift.title': 'Windows undid a tweak', // drift
  'kind.drift.desc': 'Windows (often an update) or another app changed back a tweak Vizor made, or Vizor re-applied it for you.', // drift
  'kind.bypass-auto.title': 'Bypass started or stopped for Roblox or Discord', // dashwarn
  'kind.bypass-auto.desc': 'The bypass started because Roblox (or Discord) opened, or stopped after it closed (Bypass › Start automatically).', // dashwarn
  'kind.weekly.title': 'Weekly recap', // weekly
  'kind.weekly.desc': 'On Mondays: last week’s play time, FPS and stutter. It waits until no game is running.', // weekly
  'kind.shader-driver.title': 'New graphics driver', // shaderdriver
  'kind.shader-driver.desc': 'Once after a graphics driver update: the old shader caches can be cleaned in Tools › Disk cleaner. It waits until no game is running.', // shaderdriver
  'kind.crash.title': 'Game crashed', // crash
  'kind.crash.desc': 'Right after a game crashes: what failed, from Windows’ crash record. The session in Sessions › History keeps the details.', // crash
  'kind.shader-warmup.title': 'Shaders are rebuilding', // warmup
  'kind.shader-warmup.desc': 'When a game starts for the first time after a shader clean or a graphics driver update: expect some stutter for a few minutes.', // warmup
  'kind.start-fail.title': 'Game closed right after starting', // startfail
  'kind.start-fail.desc': 'When a game closes right after starting because a Microsoft file it needs (Visual C++, DirectX) is not installed. Install opens Microsoft’s download page.', // startfail
  'kind.discord-clips.title': 'Discord Clips is recording a game', // clips
  'kind.discord-clips.desc': 'Once per game: Discord’s Clips recorder uses a lot of CPU while you play and can cause lag. Turning it off is done in Discord.', // clips
  // "Show an example" (a sample, not a real event)
  'ex.boost-ready.title': 'Example game started: boost ready',
  'ex.boost-ready.body': 'This is an example. Open Vizor and press Apply to boost the game.',
  'ex.profile.title': 'Example game: profile applied',
  'ex.profile.body': 'This is an example. Vizor applied the game profile for this game.',
  'ex.scene.title': 'Example game: scene applied',
  'ex.scene.body': 'This is an example. Vizor applied the scene for this game.',
  'ex.weak-game.title': 'Example game: recognised by a shared name',
  'ex.weak-game.body': 'This is an example. A program with a shared name was counted as the game. Nothing was applied by itself.',
  'ex.recap.title': 'Example game: recap',
  'ex.recap.body': 'This is an example. 1 h 20 min played, 144 fps on average, ping 32 ms.',
  'ex.refresh-failed.title': 'Example game: refresh rate not changed',
  'ex.refresh-failed.body': 'This is an example. The refresh rate could not be set.',
  'ex.crosshair-failed.title': 'Example game: crosshair not shown',
  'ex.crosshair-failed.body': 'This is an example. The crosshair could not be shown.',
  'ex.bypass-failed.title': 'Example game: bypass did not start',
  'ex.bypass-failed.body': 'This is an example. The bypass could not be started.',
  'ex.bypass-stopped.title': 'Example game: bypass stopped',
  'ex.bypass-stopped.body': "This is an example. Vizor stopped the bypass because the game's anti-cheat does not allow it.",
  'ex.gate.title': 'Example game: anti-cheat warning',
  'ex.gate.body': "This is an example. Vizor skipped one action because of the game's anti-cheat.",
  'ex.risky-skipped.title': 'Example game: risky actions skipped',
  'ex.risky-skipped.body': 'This is an example. Risky actions are skipped for this session.',
  'ex.drivers.title': 'Example game: drivers worth a look',
  'ex.drivers.body': "This is an example. A driver the game's anti-cheat may object to was found.",
  'ex.battery.title': 'Example mouse: battery low',
  'ex.battery.body': 'This is an example. 15% left.',
  'ex.auto-backup.title': 'Automatic backup failed',
  'ex.auto-backup.body': 'This is an example. The backup folder could not be written to.',
  'ex.kill-clip.title': 'CS2 clip saved: 2 kills', // cs2clips
  'ex.kill-clip.body': 'This is an example. OBS saved the replay buffer on de_mirage.', // cs2clips
  'ex.drift.title': 'Windows undid 2 Vizor tweaks', // drift
  'ex.drift.body': 'This is an example. Open Doctor to re-apply them or keep them as they are.', // drift
  'ex.bypass-auto.title': 'Bypass started because Roblox opened', // dashwarn
  'ex.bypass-auto.body': 'This is an example. It stops by itself after Roblox closes.', // dashwarn
  'ex.weekly.title': 'Your week in games is ready', // weekly
  'ex.weekly.body': 'This is an example. 11 h 20 min played last week.', // weekly
  'ex.shader-driver.title': 'Graphics driver updated to 591.44', // shaderdriver
  'ex.shader-driver.body': 'This is an example. Old shader caches are no longer used. Review them in the Cleaner?', // shaderdriver
  'ex.crash.title': 'Example game crashed', // crash
  'ex.crash.body': 'This is an example. It failed in nvwgf2umx.dll. Likely cause: NVIDIA graphics driver.', // crash
  'ex.shader-warmup.title': 'Shaders are rebuilding', // warmup
  'ex.shader-warmup.body': 'This is an example. First launch after a shader clean: expect some stutter for a few minutes.', // warmup
  'ex.start-fail.title': 'Example game closed right after starting', // startfail
  'ex.start-fail.body': 'This is an example. It needs Visual C++ 2015–2022 (32-bit), and that is not installed.', // startfail
  'ex.discord-clips.title': 'Discord Clips is recording Example game', // clips
  'ex.discord-clips.body': 'This is an example. It’s using 56% of a CPU core and can cause lag. Turn it off: Discord › Settings › Clips.', // clips
  // search
  'search.title': 'Notifications',
  'search.kw': 'notifications, toasts, windows notifications, alerts, popups, mute, quiet, turn off notifications, bell'
} as const satisfies AreaCatalog
