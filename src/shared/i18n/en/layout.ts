/** English texts of the "layout" area: the page layout system (components/layout.tsx), the Settings groups and the Dashboard's sections. */
import type { AreaCatalog } from '../types'

export const layout = {
  // components/layout.tsx
  more: 'More',
  moreAria: 'More about {title}',
  'fold.more': 'More options ({count})',
  'fold.needsLook': 'Something here needs a look',
  'crumbs.label': 'You are here',

  // planc: the live bar (components/LiveBar.tsx) and its setting
  'live.label': 'Live status',
  'live.game': 'Current game: {game}',
  'live.fpsUnavailable': 'FPS unavailable',
  'live.vram': 'VRAM full · {used} / {total} GB', // vram
  'live.micLevel': 'Microphone level',
  'live.doctorNever': 'Doctor not run yet',
  'live.doctorAt': 'Last check-up: {time}',
  'live.setting': 'Live status bar',
  'live.settingDesc': 'Shows the game, FPS, microphone, bypass and Doctor above every page.',
  'live.full': 'Full',
  'live.compact': 'Compact',
  'live.hidden': 'Hidden',
  'live.fps': 'FPS: {fps}',
  'live.bypass': 'Bypass: {state}',
  'live.doctor': 'Doctor: {state}',
  'live.error': 'The live bar could not read the Doctor result: {error}',
  'live.micMeters': 'Microphone meters',
  'live.kw': 'live bar, status bar, top bar, fps, microphone meter, hide',

  // Settings: the sub-navigation
  'settings.sub': 'Pick a group on the left. The search finds every setting.',
  'settings.nav': 'Settings groups',
  'view.general': 'General',
  'view.general.sub': 'Language, detail level and setup.',
  'view.appearance': 'Appearance',
  'view.appearance.sub': 'Theme, snow, navigation and size.',
  'view.notifications': 'Notifications',
  'view.notifications.sub': 'Which Windows notifications Vizor shows.',
  'view.startup': 'Startup & tray',
  'view.startup.sub': 'How Vizor starts and where it waits.',
  'view.hotkeys': 'Hotkeys',
  'view.hotkeys.sub': 'Keys that work everywhere, also in games.',
  'view.connections': 'Integrations',
  'view.connections.sub': 'OBS, CS2 kill clips and the Vex link.',
  'view.data': 'Data & backup',
  'view.data.sub': 'Back up, restore and what Vizor records.',
  'view.updates': 'Updates',
  'view.updates.sub': 'Your version and new releases.',
  'view.advanced': 'Advanced',
  'view.advanced.sub': 'Network, protected apps and folders.',
  'view.about': 'About',
  'view.about.sub': 'Version and credits.',

  // Settings › General
  'general.sec.language': 'Language & level',
  'general.sec.languageSub': 'How Vizor talks to you and how much it shows.',
  'general.languageDesc': 'App, tray menu and notifications. Changes at once.',
  'general.levelDesc': 'Basic shows the everyday options, Advanced shows all.',
  'general.debugDesc': 'Raw numbers, logs and process IDs.',
  'general.sec.setup': 'Setup',
  'general.sec.setupSub': 'The guided setup and the admin helper.',
  'general.wizardDesc': 'Language, look, games and start-up, one step at a time.',
  'general.helperMore': 'What the helper does',

  // Settings › Appearance
  'appearance.themeSub': 'Colours of the app window. The overlay and crosshair keep their own.',
  'appearance.layoutSub': 'How the pages are listed. Both have the same pages.',
  'appearance.sec.text': 'Text & size',
  'appearance.sec.textSub': 'Window size, style and font.',

  // Settings › Notifications
  'notifications.sec.main': 'Windows notifications',
  'notifications.sec.mainSub': 'Turn them all on or off at once.',
  'notifications.sec.quietSub': 'Keep Vizor quiet during a game.',
  'notifications.sec.kinds': 'Kinds',
  'notifications.sec.kindsSub': 'Turn single kinds on or off.',

  // Settings › Startup & tray
  'startup.sec.start': 'When Windows starts',
  'startup.sec.startSub': 'Start with Windows and the wait after sign-in.',
  'startup.sec.window': 'Window & tray',
  'startup.sec.windowSub': 'Opening and closing the Vizor window.',
  'startup.delayDesc': 'Gives Windows a head start after you sign in.',
  'startup.minimisedDesc': 'From the Start menu or a shortcut.',
  'startup.close': 'Closing the window',
  'startup.closeDesc': 'Vizor keeps running in the tray.',

  // Settings › Hotkeys
  'hotkeys.sec.quick': 'Quick keys',
  'hotkeys.sec.quickSub': 'Overlay, gamma, crosshair and quick actions.',
  'hotkeys.sec.all': 'All shortcuts',
  'hotkeys.sec.allSub': 'Every key Vizor listens for, with conflicts.',
  'hotkeys.sec.voice': 'Voice',
  'hotkeys.sec.voiceSub': 'Push-to-listen voice commands.',

  // Settings › Data & backup, Advanced
  'data.sec.backup': 'Backup',
  'data.sec.backupSub': 'Your settings in one file, by hand or on a schedule.',
  'data.sec.records': 'Records',
  'data.sec.recordsSub': 'What Vizor changed and what it recorded.',
  'advanced.sec.network': 'Network',
  'advanced.sec.networkSub': 'Measuring while a game runs.',
  'advanced.sec.safety': 'Protected apps',
  'advanced.sec.safetySub': 'Apps Vizor never closes, pauses or changes.',
  'advanced.sec.folders': 'Folders',
  'advanced.sec.foldersSub': 'Where Vizor finds Zapret.',
  'advanced.sec.debug': 'Diagnostics',
  'advanced.sec.debugSub': 'The data folder and what Vizor itself uses.',

  // Dashboard
  'dash.sub': 'Your PC at a glance. What Vizor changes is undone when the game closes.',
  'dash.eyebrow': 'Readiness',
  'dash.sec.quick': 'Quick actions',
  'dash.sec.quickSub': 'Jump straight to the common jobs.',
  'dash.sec.live': 'Live status',
  'dash.sec.liveSub': 'What runs right now.',
  'dash.sec.recap': 'Last game',
  'dash.sec.recapSub': 'How your last match ran.',
  'dash.sec.activity': 'Activity',
  'dash.sec.activitySub': 'Network and recent sessions.',
  'dash.sec.shortcuts': 'Shortcuts',
  'dash.sec.shortcutsSub': 'Quick strip and scenes.',
  // planc step 2: Home
  'dash.sec.games': 'Your games',
  'dash.sec.gamesSub': 'Open a game to set it up, boost it or play.',
  'dash.game.open': 'Open',
  'dash.game.notRunning': 'Not running',
  'dash.game.boosted': 'Running, boosted',
  'dash.game.all': 'All games ({count})',
  'ring.label': '{passed} of {total} checks passed in the last Doctor scan',
  // planc step 5: the Doctor's Check-up view
  'doc.toFix': { one: 'To fix ({count})', other: 'To fix ({count})' },
  'doc.passed': { one: 'Passed check ({count})', other: 'Passed checks ({count})' },
  'doc.noFix': 'No fix in Vizor',
  'doc.noFixWhy': 'Vizor can\'t do this for you. Follow "What to do".'
} as const satisfies AreaCatalog
