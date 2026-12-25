/**
 * Start options (start-options.json, its own version): how Vizor opens when it starts with Windows,
 * how long it waits after sign-in before it starts its work, and the pure decisions made from them.
 *
 * "Open Vizor minimised when I open it myself" is NOT in this file: it is the older data.json setting
 * `settings.startMinimized` (and the Audio page's own "start minimised" in mic.json), which now only
 * applies when the person opens Vizor themselves. A start with Windows follows `loginWindow` here.
 *
 * Nothing here touches the system.
 */
import { z } from 'zod'
import { isLanguage, type Language } from './i18n'

export const STARTOPTS_FILE = 'start-options.json'
export const STARTOPTS_FILE_VERSION = 1

/**
 * The argument Windows passes when it starts Vizor at sign-in. The login item has always been
 * registered with exactly this argument; changing it would orphan existing registrations.
 */
export const START_AT_LOGIN_ARG = '--minimised'

/** How the window opens when Vizor starts with Windows. "tray" is the behaviour before this option existed. */
export const LOGIN_WINDOW_MODES = ['tray', 'window'] as const
export type LoginWindowMode = (typeof LOGIN_WINDOW_MODES)[number]

/** Seconds Vizor waits after sign-in before it starts its work. 0 = no wait (the behaviour before this option existed). */
export const START_DELAYS = [0, 15, 30, 60] as const
export type StartDelay = (typeof START_DELAYS)[number]

const delaySchema = z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)])

export const startOptsFileSchema = z
  .object({
    version: z.literal(STARTOPTS_FILE_VERSION),
    loginWindow: z.enum(LOGIN_WINDOW_MODES),
    delaySec: delaySchema
  })
  .strict()
export type StartOptsFile = z.infer<typeof startOptsFileSchema>

export function createDefaultStartOpts(): StartOptsFile {
  return { version: STARTOPTS_FILE_VERSION, loginWindow: 'tray', delaySec: 0 }
}

export const startOptsPatchSchema = z
  .object({
    loginWindow: z.enum(LOGIN_WINDOW_MODES).optional(),
    delaySec: delaySchema.optional()
  })
  .strict()
export type StartOptsPatch = z.infer<typeof startOptsPatchSchema>

export function applyStartOptsPatch(f: StartOptsFile, patch: StartOptsPatch): StartOptsFile {
  return {
    ...f,
    ...(patch.loginWindow !== undefined ? { loginWindow: patch.loginWindow } : {}),
    ...(patch.delaySec !== undefined ? { delaySec: patch.delaySec } : {})
  }
}

export interface StartOptsState {
  file: StartOptsFile
  /** Why changes are refused (start-options.json could not be read), or null. The defaults are used meanwhile. */
  loadError: string | null
}

// ---- decisions -------------------------------------------------------------------------------------

/** Windows started this process at sign-in (the login item's argument is on the command line). */
export function launchedAtLogin(argv: readonly string[]): boolean {
  return argv.includes(START_AT_LOGIN_ARG)
}

/** The installer started this process after "Restart to install" (electron-builder's argument). */
export function launchedAfterUpdate(argv: readonly string[]): boolean {
  return argv.includes('--updated')
}

/*
 * What the uninstaller starts Vizor with (resources/installer.nsh). Any program can send these too, so they only
 * show a page or quit the normal way; they never undo or change anything.
 */

/** "Undo them first": open the window on Settings › Data & backup, "Before you uninstall Vizor". */
export function asksBeforeUninstall(argv: readonly string[]): boolean {
  return argv.includes('--before-uninstall')
}

/** A running Vizor quits as from its tray menu; with none running, this start ends at once. */
export function asksToQuit(argv: readonly string[]): boolean {
  return argv.includes('--quit')
}

/** How long to wait before the app's work starts: only a start at sign-in waits. */
export function startDelayMs(argv: readonly string[], opts: Pick<StartOptsFile, 'delaySec'>): number {
  return launchedAtLogin(argv) ? opts.delaySec * 1000 : 0
}

export interface ShowWindowInput {
  atLogin: boolean
  loginWindow: LoginWindowMode
  /** "Open Vizor minimised when I open it myself" (data.json startMinimized, or the Audio page's own option). */
  openMinimised: boolean
  /** The person asked for the window while Vizor was waiting (tray click, "Open Vizor", or opened it again). */
  openedDuringWait: boolean
}

/** Whether the main window is shown when the app starts. */
export function showWindowAtStart(i: ShowWindowInput): boolean {
  if (i.openedDuringWait) return true
  if (i.atLogin) return i.loginWindow === 'window'
  return !i.openMinimised
}

/**
 * The language of the waiting tray icon, from data.json read as plain JSON before the app opens it
 * properly: its stored language, else the system language (which is also what the app uses for a file
 * without one). A data.json that cannot be read is reported when the app opens it after the wait.
 */
export function waitLanguage(dataJson: unknown, system: Language): Language {
  if (typeof dataJson !== 'object' || dataJson === null) return system
  const settings = (dataJson as { settings?: unknown }).settings
  if (typeof settings !== 'object' || settings === null) return system
  const lang = (settings as { language?: unknown }).language
  return isLanguage(lang) ? lang : system
}
