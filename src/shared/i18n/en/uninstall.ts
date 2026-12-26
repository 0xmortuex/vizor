/** English texts of the "uninstall" area: "Before you uninstall Vizor" (Settings › Data & backup, src/shared/uninstall.ts). */
import type { AreaCatalog } from '../types'

export const uninstall = {
  title: 'Before you uninstall Vizor',
  stillOn: {
    one: '{count} change is still on. Undo it here, because Vizor cannot do it once it is removed.',
    other: '{count} changes are still on. Undo them here, because Vizor cannot do it once it is removed.'
  },
  reading: 'Reading what is still on',
  readFailed: 'What is still on could not be read',
  retry: 'Try again',
  backTo: 'Goes back to: {before}',
  restart: 'Needs a restart',
  helper: 'Admin helper not connected',
  helperHint: 'Undoing this needs the admin helper, which is not connected now. Vizor starts it if it is set up (Settings › General).',
  undoAll: { one: 'Undo {count} change', other: 'Undo all {count}' },
  back: 'Went back',
  failed: 'Did not go back',
  stays: { one: '{count} change stays as it is', other: '{count} changes stay as they are' },
  ready: 'You can uninstall Vizor now',
  readyText: 'None of the changes made with Vizor are still on.',
  readyStays: 'There is nothing left that Vizor can undo. The list below says what stays and why.',
  openApps: 'Open installed apps',
  openAppsRun: 'Opening the installed apps in Windows',

  footeq: 'Game EQ: Vizor’s line in Equalizer APO',
  hpeq: 'Headphone EQ: Vizor’s line in Equalizer APO',
  bypass: 'Bypass starts when you sign in to Windows',
  cs2clips: 'CS2 kill clips: Vizor’s settings file in CS2’s folder',
  cs2clipsNoRecord: 'Vizor has no record of writing {path}, so it does not delete it. Delete it yourself if you do not want it.',
  nvidia: 'NVIDIA custom resolution {size}',
  nvidiaHow: 'Vizor cannot remove it. You can delete it in NVIDIA Control Panel › Change resolution › Customize.',
  unread: 'Vizor could not read whether this is still on.',
  noEffect: 'Vizor undid this without an error, but it is still on. Try again, or change it back yourself.',
  noAnswer: 'Vizor got no result for this change.',

  kw: 'uninstall, remove vizor, delete vizor, undo everything, undo all, put back, clean up, leftovers'
} as const satisfies AreaCatalog
