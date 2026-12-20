/**
 * Cleanup of the old "Game Control Center" install after the rename to Vizor (v2.4.36).
 *
 * The rename changed the appId, so the Vizor installer installs NEXT TO the old app instead of replacing
 * it, and the old elevated scheduled task "Game Control Center Helper" stays registered. Vizor finds both
 * (read only) and offers one button that removes them. The old data folder %APPDATA%\game-control-center
 * is never touched: Vizor keeps using it (src/main/data-location.ts).
 */
import { z } from 'zod'

export const OLDAPP_FILE = 'oldapp.json'
export const OLDAPP_FILE_VERSION = 1

/** What the old builds were called (electron-builder.yml of v2.4.35). */
export const LEGACY_PRODUCT_NAME = 'Game Control Center'
export const LEGACY_APP_MODEL_ID = 'com.fadiraad.gamecontrolcenter'
/**
 * The key name electron-builder's NSIS installer gives the old app under ...\CurrentVersion\Uninstall:
 * UUID v5 of the appId in electron-builder's namespace 50e065bc-3134-11e6-9bab-38c9862bdaf3
 * (app-builder-lib NsisTarget: `UUID.v5(appInfo.id, ELECTRON_BUILDER_NS_UUID)`). The same formula gives
 * 94668aa1-ef15-58e8-a841-e82a2d9174b1 for com.fadiraad.vizor, which is what Vizor 2.4.36 registered.
 */
export const LEGACY_UNINSTALL_KEY = '10f58408-e03c-5910-8ced-88d11b85c038'
/** The uninstaller electron-builder writes: `Uninstall ${productFilename}.exe`. */
export const LEGACY_UNINSTALLER_NAME = `Uninstall ${LEGACY_PRODUCT_NAME}.exe`
/** The old app's exe (also what its elevated helper runs as). */
export const LEGACY_EXE_NAME = `${LEGACY_PRODUCT_NAME}.exe`
/** The old helper task. The new one is "Vizor Helper" (HELPER_TASK_NAME); this one is never that. */
export const LEGACY_HELPER_TASK_NAME = `${LEGACY_PRODUCT_NAME} Helper`
/** The old app's sign-in task for the bypass. The new one is "Vizor Bypass" (BYPASS_TASK_NAME). */
export const LEGACY_BYPASS_TASK_NAME = `${LEGACY_PRODUCT_NAME} Bypass`
/** Every task the old app could leave; the admin helper deletes these and no other. */
export const LEGACY_TASK_NAMES = [LEGACY_HELPER_TASK_NAME, LEGACY_BYPASS_TASK_NAME] as const
/**
 * The newest old-name release whose installer settings were checked: its electron-builder.yml (tag
 * v2.4.35) does not set nsis.deleteAppDataOnUninstall, and no commit in the repository ever did
 * (`git log --all -S deleteAppDataOnUninstall` is empty). Without that setting the uninstaller deletes
 * %APPDATA%\game-control-center only when it is given `--delete-app-data`, which is refused here.
 * A newer old-name build was never checked, so it is refused too.
 */
export const LEGACY_LAST_CHECKED_VERSION = '2.4.35'
/** The uninstaller flag that deletes the data folder. Never passed. */
export const DELETE_APP_DATA_FLAG = '--delete-app-data'
/** Flags electron-builder writes into its (Quiet)UninstallString; nothing else is accepted. */
export const ALLOWED_UNINSTALL_FLAGS = ['/allusers', '/currentuser', '/S'] as const

/** One uninstall entry of the old app, as read from the registry. */
export interface OldAppEntry {
  hive: 'HKLM' | 'HKCU'
  /** The registry view the key was in: '32' is WOW6432Node. */
  view: '64' | '32'
  /** The full key name, e.g. HKEY_LOCAL_MACHINE\Software\...\Uninstall\10f58408-... */
  key: string
  displayName: string
  displayVersion: string
  publisher: string
  installLocation: string
  uninstallString: string
  quietUninstallString: string
}

/** What the old helper task runs (from `schtasks /query /xml`). */
export interface OldAppTask {
  name: string
  command: string | null
  arguments: string | null
  runLevel: string | null
  /** Its action is the old app's exe with --admin-helper: it is the old helper and nothing else. */
  looksLikeHelper: boolean
}

export type OldAppStepId = 'running' | 'safety' | 'uninstall' | 'task' | 'verify' | 'data'
export interface OldAppStep {
  id: OldAppStepId
  state: 'ok' | 'failed' | 'skipped'
  /** Plain words, in the app's language. */
  text: string
}

export interface OldAppRun {
  at: string
  ok: boolean
  steps: OldAppStep[]
  /** Debug: every line that was also written to helper.log. */
  log: string[]
}

export type OldAppDismissed = 'none' | 'version' | 'never'

export interface OldAppStatus {
  /** False until the first check after start finished. */
  checked: boolean
  entries: OldAppEntry[]
  task: OldAppTask | null
  /** PIDs of running "Game Control Center.exe" processes. */
  runningPids: number[]
  /** Why the registry or the task could not be read (plain words), or null. */
  registryError: string | null
  taskError: string | null
  /** True when the old app or its task is there. */
  found: boolean
  dismissed: OldAppDismissed
  /** Found and not hidden: the card is shown. */
  show: boolean
  /** The removal is running now. */
  busy: boolean
  lastRun: OldAppRun | null
  /** oldapp.json could not be read (hiding then raises until it is reset). */
  fileError: string | null
}

export const oldAppFileSchema = z
  .object({
    version: z.literal(OLDAPP_FILE_VERSION),
    /** "Not now": hidden while the app runs this version. */
    hiddenForVersion: z.string().max(40).nullable(),
    /** "Don't ask again". */
    neverAsk: z.boolean()
  })
  .strict()
export type OldAppFile = z.infer<typeof oldAppFileSchema>

export function defaultOldAppFile(): OldAppFile {
  return { version: OLDAPP_FILE_VERSION, hiddenForVersion: null, neverAsk: false }
}

export function dismissedState(file: OldAppFile, currentVersion: string): OldAppDismissed {
  if (file.neverAsk) return 'never'
  return file.hiddenForVersion === currentVersion ? 'version' : 'none'
}

/** Compares dotted version numbers ("2.4.35"); null when either is not one. */
export function compareVersions(a: string, b: string): number | null {
  const re = /^\d+(\.\d+){0,3}$/
  if (!re.test(a.trim()) || !re.test(b.trim())) return null
  const pa = a.trim().split('.').map(Number)
  const pb = b.trim().split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/** The exe and the flags of an uninstall command line, or null when it is not `"<exe>" flag flag`. */
export function splitCommandLine(line: string): { exe: string; args: string[] } | null {
  const s = line.trim()
  let exe: string
  let rest: string
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1)
    if (end < 0) return null
    exe = s.slice(1, end)
    rest = s.slice(end + 1)
    if (rest !== '' && !/^\s/.test(rest)) return null
  } else {
    // Unquoted: only a path without spaces is unambiguous.
    const m = /^(\S+)(.*)$/.exec(s)
    if (!m) return null
    exe = m[1] as string
    rest = m[2] as string
  }
  if (exe === '' || exe.includes('"')) return null
  const args = rest.trim() === '' ? [] : rest.trim().split(/\s+/)
  if (args.some((a) => a.includes('"'))) return null
  return { exe, args }
}
