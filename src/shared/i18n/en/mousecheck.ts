/** English texts of the "mousecheck" area: Doctor › Mouse & controller (src/main/mousecheck, pages/mousecheck). */
import type { AreaCatalog } from '../types'

export const mousecheck = {
  'view.label': 'Mouse & controller',
  'view.sub': "Test your mouse's report rate and see which controllers are connected.",

  'ui.mouseTitle': 'Mouse',
  'ui.lastTest': 'Last test {at}',
  'ui.notTested': 'Not tested yet',
  'ui.hz': '{hz} Hz',
  'ui.steady': 'steady · ±{jitter} ms',
  'ui.uneven': 'uneven · ±{jitter} ms',
  'ui.test': 'Test my mouse',
  'ui.hint': 'Press the button, then move the mouse in circles over this window for 5 seconds.',
  'ui.moving': 'Keep moving the mouse in circles over this window…',
  'ui.tooLittle': 'Too little movement was recorded. Test again and keep moving the mouse over this window for the whole 5 seconds.',
  'ui.unsupported': "This window can't read the mouse's raw reports, so the test can't run.",
  'ui.lowNote': "Below 500 Hz. Choose 1000 Hz in your mouse's own software, then test again.",
  'ui.padsTitle': 'Controllers',
  'ui.padSlot': 'Controller in slot {slot}',
  'ui.connected': 'connected',
  'ui.noPads': 'No Xbox-compatible controller is connected.',
  'ui.padNote': "Vizor can't measure a controller's polling rate: the Windows controller interface (XInput) doesn't report it. Only Xbox-compatible controllers are listed.",
  'ui.padsRefresh': 'Check again',
  'ui.padsError': 'The controllers could not be read: {error}',

  'doc.title': 'Mouse report rate',
  'doc.notTested': 'Your mouse has not been tested yet. Doctor › Mouse & controller measures it in 5 seconds.',
  'doc.ok': 'Your mouse runs at {hz} Hz (tested {at}).',
  'doc.low': 'Your mouse runs at {hz} Hz (tested {at}). Below 500 Hz the pointer moves in bigger steps in fast games.',
  'doc.lowTodo': "Choose 1000 Hz as the report rate (polling rate) in your mouse's own software, then test again in Doctor › Mouse & controller.",
  'doc.loadError': 'The saved mouse test could not be read: {error}',
  'doc.loadErrorTodo': 'Close Vizor, delete mouse-check.json in the Vizor data folder, then test your mouse again.',

  'files.label': 'Mouse test',
  'files.last': 'Last test: {hz} Hz',
  'files.none': 'Not tested yet',

  'search.title': 'Test my mouse (report rate)',
  'search.kw': 'mouse, polling rate, report rate, hz, 1000 hz, 500 hz, jitter, controller, gamepad, xinput, xbox controller'
} as const satisfies AreaCatalog
