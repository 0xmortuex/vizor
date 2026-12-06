/** English texts of the "startopts" area: Settings › Startup, the waiting tray icon after sign-in, the login item's errors. */
import type { AreaCatalog } from '../types'

export const startopts = {
  title: 'Startup',
  withWindows: 'Start with Windows',
  withWindowsDesc: 'Vizor starts when you sign in to Windows.',
  safeMode: 'Safe mode: start with Windows is not changed.',
  loginWindow: 'When Vizor starts with Windows',
  loginWindowDesc: 'Only for a start at sign-in.',
  'loginWindow.tray': 'Hidden in the tray',
  'loginWindow.window': 'Open the window',
  delay: 'Wait before starting',
  delayDesc: 'After you sign in, Vizor waits this long before it starts its work (game detection, engines, network checks, the microphone), so Windows is ready sooner. The tray icon shows the time left and has Start now.',
  'delay.off': 'Off',
  'delay.seconds': '{seconds} s',
  manualMinimised: 'Open Vizor minimised when I open it myself',
  manualMinimisedDesc: 'The window stays in the tray when you open Vizor from the Start menu or a shortcut. A start with Windows follows the option above.',
  save: 'Save the start options',
  loadError: 'The start options could not be read. Vizor starts without a wait and hidden in the tray until this is fixed.',
  reset: 'Keep a copy and start fresh',
  resetRun: 'Reset the start options',
  resetDone: 'The start options were reset. The old file was kept.',

  'tray.startingIn': 'Starting in {seconds} s',
  'tray.startNow': 'Start now',
  'tray.open': 'Open {app}',
  'tray.quit': 'Quit',

  'loginItem.failed': 'Windows did not accept the change to start with Windows: {error}',
  'loginItem.refusedOn': 'Windows did not turn on start with Windows. A policy or a security program on this PC may block it.',
  'loginItem.refusedOff': 'Windows did not turn off start with Windows. A policy or a security program on this PC may block it; you can also turn it off in Task Manager › Startup apps.',

  'files.label': 'Settings › Startup (how Vizor opens at sign-in, the wait before starting)',

  'search.withWindows': 'Start with Windows',
  'search.loginWindow': 'How Vizor opens at sign-in',
  'search.delay': 'Wait before starting after sign-in',
  'search.kw': 'startup, start with windows, sign in, login, boot, tray, hidden, delay, wait, slow start, minimised, minimized'
} as const satisfies AreaCatalog
