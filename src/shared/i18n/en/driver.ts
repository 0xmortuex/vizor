/** English texts of the "driver" area (graphics driver check: pages/driver/, search/entries-driver.ts, the Dashboard tile, the data file). */
import type { AreaCatalog } from '../types'

export const driver = {
  title: 'Graphics driver',
  checkNow: 'Check now',
  checkRun: 'Check for a newer graphics driver',
  checking: 'Checking your graphics driver…',
  failedTitle: 'The graphics driver check did not run',
  detectFailed: 'Your graphics cards could not be read',
  noGpu: 'No graphics card was found.',
  fake: 'Made-up example data (safe mode). Nothing was read from this PC and nothing was sent.',
  checkedAt: 'Checked {time}.',
  nextAt: 'Next automatic check: {time}.',
  open: 'Open download page',
  openRun: 'Open the driver download page',

  'basic.update': 'Your {vendor} driver {version} — a newer one ({latest}) is available.',
  'basic.current': 'Your {vendor} driver {version} is the newest.',
  'basic.newer': 'Your {vendor} driver {version} is newer than the newest one NVIDIA lists ({latest}).',
  'basic.installed': 'Your {vendor} driver is {version}.',
  'basic.unknown': 'The driver version of {name} could not be read ({raw}). The newest is {latest}.',
  'basic.manual': 'Your {vendor} driver is {version}.',
  'basic.manualWhy': 'Vizor can’t check for {vendor} driver updates automatically. The download page shows the newest driver for your card.',
  'basic.other': '{name} uses driver {version}. Vizor can’t check this adapter automatically.',
  'basic.howTo': 'Vizor never downloads or installs drivers. The button opens NVIDIA’s page in your browser.',

  'chip.update': 'Update available',
  'chip.current': 'Up to date',
  'chip.error': 'Not checked',
  'chip.pending': 'Not checked yet',
  'chip.unknown': 'Unknown version',
  'chip.manual': 'Can’t check automatically',

  'err.title': 'Could not check for a newer driver',
  'err.offline': 'Vizor could not reach NVIDIA. Check your internet connection and try again. ({detail})',
  'err.http': 'NVIDIA’s server answered with an error. Try again later. ({detail})',
  'err.format': 'NVIDIA’s answer was not in the expected format. ({detail})',
  'err.noProduct': 'Your card is not in NVIDIA’s driver list. ({detail})',
  'err.noRelease': 'NVIDIA lists no driver for your card and Windows version. ({detail})',

  'adv.track': 'Compare with',
  'adv.trackRun': 'Change the driver line',
  'adv.trackHint': 'Game Ready drivers are made for the newest games. Studio drivers are tested longer for creative apps. Both come from NVIDIA.',
  'adv.gameReady': 'Game Ready',
  'adv.studio': 'Studio',
  'adv.allGpus': 'All graphics cards',
  'adv.card': 'Card',
  'adv.installed': 'Installed',
  'adv.state': 'State',
  'adv.release': '{version} ({date})',
  'adv.none': 'None listed',
  'adv.notChecked': 'Not checked',

  'debug.sentTitle': 'What is sent',
  'debug.sent':
    'Only for NVIDIA cards. 1) NVIDIA’s product list is downloaded with no information about this PC; your card’s name is matched on this PC. 2) NVIDIA’s driver lookup gets the product series id (psid), the product id (pfid), the Windows version id (57 = Windows 10, 135 = Windows 11), the language 1033 and fixed filters. No serial numbers, device ids, user or computer names, and no cookies. For AMD, Intel and other cards nothing is sent.',
  'debug.wmi': 'Raw values from Windows (Win32_VideoController)',
  'debug.smiNotRun': 'Not run (no NVIDIA card, or nvidia-smi is not installed).',
  'debug.smiFailed': 'nvidia-smi failed: {error}',
  'debug.requests': 'Request URLs',
  'debug.noRequests': 'No request was made.',
  'debug.response': 'NVIDIA’s answer for {name} (start)',
  'debug.ids': 'Matched "{product}": psid {psid}, pfid {pfid}, osID {os}',

  'broken.title': 'The driver check file could not be read',
  'broken.reset': 'Keep a copy and start fresh',

  'tile.label': 'Graphics driver',
  'tile.value': '{latest} available',
  'tile.hint': 'You have {version}',
  'tile.aria': 'Graphics driver: you have {version}, {latest} is available. Open Doctor.',

  'files.label': 'Graphics driver check (last NVIDIA lookup)',
  'files.gameReady': 'Compares with Game Ready drivers',
  'files.studio': 'Compares with Studio drivers',
  'files.checked': 'Last checked {at} (UTC)',
  'files.never': 'Not checked yet',

  'search.title': 'Check for a newer graphics driver',
  'search.card': 'Graphics driver',
  'search.kw': 'graphics driver, gpu driver, nvidia, geforce, game ready, studio, amd, radeon, intel, update driver, driver version'
} as const satisfies AreaCatalog
