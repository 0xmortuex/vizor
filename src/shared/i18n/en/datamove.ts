/** English texts of the "datamove" area: the data folder copy from %APPDATA%\game-control-center to %APPDATA%\vizor (src/main/data-location.ts). */
import type { AreaCatalog } from '../types'

export const datamove = {
  // notification centre (once, at the start that copied or failed)
  'notice.copiedTitle': 'Vizor moved its data folder',
  'notice.copiedBody': 'Your settings were copied from {legacy} to {dir} and every file was checked. The old folder is kept.',
  'notice.failedTitle': 'Vizor could not move its data folder',
  'notice.failedBody': 'Copying {legacy} to {dir} failed: {error}. Nothing was deleted. Vizor keeps using the old folder and tries again at the next start. Details are on the Doctor page.',
  // Doctor row (group "Saved data")
  'doc.title': 'Data folder',
  'doc.here': 'Vizor keeps its data in {dir}.',
  'doc.movedBefore': 'Vizor keeps its data in {dir}. The old folder {legacy} was copied here at an earlier start and is not copied again.',
  'doc.copied': 'Your data was copied from the old folder {legacy} to {dir} at this start ({files} files, each one checked). The old folder is kept; you can delete it yourself later.',
  'doc.copiedNoMarker': 'Your data was copied from {legacy} to {dir}, but the note that marks the old folder as copied could not be written: {error}. If data.json is ever removed from {dir}, Vizor would copy the old folder again.',
  'doc.copiedNoMarkerTodo': 'Check that you can write to the old folder, or delete the old folder if you no longer need it.',
  'doc.failed': 'Vizor could not copy its data from {dir} to {target}: {error}. Nothing was deleted; Vizor uses the old folder {dir} for now.',
  'doc.failedTodo': 'Close the old Game Control Center if it is open, then restart Vizor: it tries again at every start. If it keeps failing, turn on Advanced and save a diagnostics report here, under This PC.',
  // admin helper and bypass autostart tasks registered with the old folder
  'helper.oldDir': 'The admin helper task "{task}" still uses the data folder {taskDir}, but Vizor now keeps its data in {dir}. Set up the admin helper again (Settings › Admin helper › Set up admin helper, one Windows prompt) so it uses the new folder.',
  'helper.noDir': 'The admin helper task "{task}" does not name a data folder. Set up the admin helper again (Settings › Admin helper › Set up admin helper, one Windows prompt).',
  'autostart.oldDir': 'The sign-in task still reads your bypass profiles from {taskDir}, not from {dir}. Turn autostart off and on again so it uses the new folder.'
} as const satisfies AreaCatalog
