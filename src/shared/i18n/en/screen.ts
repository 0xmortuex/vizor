/** English texts of the "screen" area (the Screen page, from Vizor). */
import type { AreaCatalog } from '../types'

export const screen = {
  // pages/Screen.tsx
  title: 'Screen',
  sub: 'Resolution, eye protection and the picture filter, from Vizor.',
  loading: 'Reading the display',
  loadFailed: 'The display could not be read',
  resetBroken: 'Start screen.json again',

  // resolution card
  'res.title': 'Resolution',
  'res.sub': 'Starred ones stay at the top. A size narrower than your screen is stretched to fill it.',
  'res.now': 'Now {width} x {height}, {hz} Hz',
  'res.apply': 'Apply',
  'res.inUse': 'In use',
  'res.goBack': 'Go back',
  'res.goBackTo': 'Go back to {size}',
  'res.star': 'Keep {size} at the top',
  'res.unstar': 'Stop keeping {size} at the top',
  'res.remove': 'Remove {size}',
  'res.removeConfirm': 'Remove {size} from the list?',
  'res.custom': 'Custom',
  'res.stretched': 'stretched',
  'res.notListed': 'not listed by Windows',
  'res.maxHz': 'up to {hz} Hz',
  'res.addTitle': 'Add a resolution',
  'res.width': 'Width',
  'res.height': 'Height',
  'res.add': 'Add',
  'res.addHint': 'The width is rounded to a multiple of 8. A size Windows does not list is added as an NVIDIA custom resolution when you apply it.',
  'res.noNvidia': 'No NVIDIA driver answered, so only the sizes Windows lists can be used.',
  'res.safeMode': 'Safe mode: the display is not changed, a made-up one is shown.',
  'res.applying': 'Change the resolution',
  'res.saving': 'Save the resolution list',

  // errors from the main process
  'res.unreadable': 'The display modes could not be read: {error}',
  'res.outOfRange': 'A resolution must be between 640 x 480 and 7680 x 4320.',
  'res.already': '{size} is already on the list.',
  'res.full': 'The list holds at most {max} resolutions.',
  'res.notListedNoNvidia': 'Windows does not list {size} for this display, and without an NVIDIA driver it cannot be added.',
  'res.stillMissing': '{size} was added through NVIDIA, but Windows still does not list it.',
  'res.failed': 'Windows did not switch to {size} (code {code}).',
  'res.noPrevious': 'There is no earlier resolution to go back to.',
  'nv.unavailable': 'The NVIDIA driver did not answer.',
  'nv.noDisplay': 'The NVIDIA driver does not know the main display.',
  'nv.missingFunction': 'This NVIDIA driver does not have the function {id}.',
  'nv.timing': 'NVIDIA could not work out a timing for this size at this refresh rate (code {code}).',
  'nv.tryFailed': 'NVIDIA refused the custom resolution (code {code}).',
  // doctor/data-files.ts
  'files.label': 'Screen: resolution list',
  'files.defaults': 'The default resolution list',
  'files.list': 'Resolutions on the list: {count}',
  'nv.saveFailed': 'NVIDIA could not save the custom resolution (code {code}).'
} as const satisfies AreaCatalog
