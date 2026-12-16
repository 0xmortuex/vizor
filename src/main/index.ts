/**
 * One exe, two roles:
 *   normal start            -> the app (runs as the normal user)
 *   start with --admin-helper -> the elevated helper (only via the scheduled task)
 */
import { app, dialog } from 'electron'
import { APP_NAME, HELPER_FLAG } from '../shared/app'
import { runHelper } from '../helper/main'
import { helperLogFile } from '../helper/admin-folder'
import { startApp } from './app'
import { HelperLog } from './helper/log'

/** The helper's own log under Program Files (only an elevated helper can write it): never a file in the user's folders. */
function helperLog(): HelperLog {
  return new HelperLog(helperLogFile(), 'helper')
}

if (process.argv.includes(HELPER_FLAG)) {
  app.disableHardwareAcceleration()
  runHelper(process.argv, (code) => app.exit(code)).catch((err: unknown) => {
    // The helper has no window: its failure goes to helper.log, which the app can open.
    helperLog().error(`helper entry failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    app.exit(1)
  })
} else {
  startApp().catch((err: unknown) => {
    dialog.showErrorBox(`${APP_NAME} could not start`, err instanceof Error ? (err.stack ?? err.message) : String(err))
    app.exit(1)
  })
}
