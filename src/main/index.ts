/**
 * One exe, two roles:
 *   normal start            -> the app (runs as the normal user)
 *   start with --admin-helper -> the elevated helper (only via the scheduled task)
 */
import './ps-module-path' // first: before anything can start a program
import { app, dialog } from 'electron'
import { APP_NAME, HELPER_FLAG } from '../shared/app'
import { releasesUrl } from '../shared/updates'
import { runHelper } from '../helper/main'
import { helperLogFile } from '../helper/admin-folder'
import { startApp } from './app'
import { HelperLog } from './helper/log'
import { t } from './i18n'

/** The helper's own log under Program Files (only an elevated helper can write it): never a file in the user's folders. */
function helperLog(): HelperLog {
  return new HelperLog(helperLogFile(), 'helper')
}

// Chromium's remote-debugging switches are not covered by a fuse: with one, any program could drive Vizor's windows
// (and through them the admin helper). An installed Vizor never needs them, so it refuses to start.
const DEBUG_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address']

if (app.isPackaged && DEBUG_SWITCHES.some((s) => app.commandLine.hasSwitch(s))) {
  app.exit(1)
} else if (process.argv.includes(HELPER_FLAG)) {
  app.disableHardwareAcceleration()
  runHelper(process.argv, (code) => app.exit(code)).catch((err: unknown) => {
    // The helper has no window: its failure goes to helper.log, which the app can open.
    helperLog().error(`helper entry failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    app.exit(1)
  })
} else {
  startApp().catch((err: unknown) => {
    dialog.showErrorBox(t('main.noStart.title', { app: APP_NAME }), `${t('main.noStart.todo', { app: APP_NAME, url: releasesUrl })}\n\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    app.exit(1)
  })
}
