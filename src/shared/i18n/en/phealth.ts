/**
 * English texts of the "phealth" area: the Devices & health pages (Battery, Doctor, Tools, Sessions) and the
 * Library and Gamma light pages in the page layout (2.4.43). Short lines only: the text diet.
 */
import type { AreaCatalog } from '../types'

export const phealth = {
  // Doctor
  'doc.sub': 'Checks that this PC and Vizor are ready to play. It only reads.',
  'doc.heroLabel': 'Health result',
  'doc.eyebrow': 'PC health',
  'doc.nav': 'Doctor groups',
  'doc.view.checks': 'Checks',
  'doc.view.checksSub': 'Problems first. Advanced also lists what passed.',
  'doc.view.audio': 'Audio devices',
  'doc.view.audioSub': 'Headsets that drop out and mics Windows will not open.',
  'doc.view.stutter': 'Stutter & drivers',
  'doc.view.stutterSub': 'Find the driver behind stutter and check your graphics driver.',
  'doc.view.pc': 'This PC',
  'doc.view.pcSub': 'Your hardware and which features work on it.',
  'doc.view.backup': 'Backup',
  'doc.view.backupSub': 'One file with your Vizor settings, games and sounds.',
  'doc.view.history': 'History',
  'doc.view.historySub': 'Past check-ups, and the restore points Vizor made before a change.',
  'doc.allGood': 'Nothing to fix. Advanced lists every check.',

  // Battery
  'bat.sub': 'Your wireless headset and mouse: level, time left and a low warning.',
  'bat.heroLabel': 'Battery status',
  'bat.eyebrow': 'Wireless devices',
  'bat.allOff': 'No device is on right now',
  'bat.sec.devices': 'Devices',
  'bat.sec.devicesSub': 'Each device’s level and how long it lasts.',
  'bat.sec.notices': 'Notices',
  'bat.sec.noticesSub': 'What Vizor reads and when it tells you.',
  'bat.readDesc': 'Read-only: nothing on a device is changed.',
  'bat.taskbarDesc': 'An icon per device next to the clock.',

  // Tools
  'tools.sub': 'Clean junk, see what fills a drive, memory, startup apps and Safe Run.',
  'tools.nav': 'Tools',
  'tools.view.cleanerSub': 'Remove temporary files and caches you choose.',
  'tools.view.spaceSub': 'See which folders fill a drive.',
  'tools.view.memorySub': 'What uses your memory right now.',
  'tools.view.startupSub': 'Choose what starts with Windows.',
  'tools.view.saferunSub': 'Try an unknown file in Windows Sandbox.',
  'tools.view.launchers': 'Installed tools',
  'tools.view.launchersSub': 'Open the vendor tools found on this PC.',

  // Sessions
  'sess.sub': 'Every time one of your games ran, and whether it was all put back.',
  'sess.heroLabel': 'Play time',
  'sess.eyebrow': 'This week',
  'sess.nav': 'Sessions groups',
  'sess.view.overview': 'Play time',
  'sess.view.overviewSub': 'Time per game and your play diary.',
  'sess.view.history': 'History',
  'sess.view.historySub': 'Every session, with what was switched on.',
  'sess.view.insights': 'Insights',
  'sess.view.insightsSub': 'What slowed your games and what changed.',
  'sess.view.timeline': 'Timeline',
  'sess.view.timelineSub': 'What happened on this PC, in order.',
  'sess.view.lag': 'Lag detection',
  'sess.view.lagSub': 'When Vizor marks a moment as lag.',

  // Gamma light
  'gamma.sub': 'Brightens shadows in dark games. Your own gamma is always put back.',
  'gamma.heroLabel': 'Gamma light status',
  'gamma.eyebrow': 'Active curve',
  'gamma.sec.presets': 'Presets',
  'gamma.sec.presetsSub': 'Click one to use it now.',
  'gamma.sec.tune': 'Tune',
  'gamma.sec.tuneSub': 'Your own curve and the hotkey.',

  // Library
  'lib.sub': 'Ready-made suggestions for each game, from public sources.',
  'lib.sec.catalog': 'Catalog',
  'lib.sec.catalogSub': 'Search by name or filter by genre.'
} satisfies AreaCatalog
