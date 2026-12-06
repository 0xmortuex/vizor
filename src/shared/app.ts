/** The one place the app's name lives. Rename here. */
export const APP_NAME = 'Vizor'

/** Folder name under %APPDATA% and the base of pipe/task names. */
export const APP_ID = 'vizor'

/** Existing installs keep using this data folder until the owner migrates it. */
export const LEGACY_APP_ID = 'game-control-center'
export const APP_MODEL_ID = 'com.fadiraad.vizor'

/** Scheduled task that runs the elevated helper (created once by the owner). */
export const HELPER_TASK_NAME = `${APP_NAME} Helper`

/** Command-line flag that switches the app exe into admin-helper mode. */
export const HELPER_FLAG = '--admin-helper'

export const DATA_FILE = 'data.json'
export const GAMMA_RESTORE_FILE = 'gamma-restore.json'
export const BOOST_SESSION_FILE = 'boost-session.json'
export const DNS_SNAPSHOT_FILE = 'dns-snapshot.json'
export const HELPER_SESSION_FILE = 'helper-session.json'
/** Rotating log written by both the app and the helper (no tokens or secrets). */
export const HELPER_LOG_FILE = 'helper.log'
