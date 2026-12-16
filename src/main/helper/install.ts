/**
 * The owner-triggered setup/removal of the helper task (one UAC prompt each).
 * Called from the Settings buttons, and from a Zapret import when the helper is
 * already set up (so the new winws.exe is pinned); never automatically otherwise.
 */
import fs from 'node:fs'
import { t } from '../i18n'
import { winwsExePath } from '../bypass/winws-args'
import {
  buildHelperTaskXml,
  buildInstallScript,
  buildUninstallScript,
  currentUserSid,
  isHelperTaskInstalled,
  randomNonce,
  runElevated,
  sha256File,
  type HelperLaunchSpec
} from './setup'
import { readSddl, writableInstallPath } from './folder-acl'

export interface InstallContext {
  isPackaged: boolean
  execPath: string
  appPath: string
  dataDir: string
  zapretDir: string
  /**
   * The winws.exe SHA-256 the owner confirmed at the last Zapret import, when the Zapret folder is
   * the app's own copy (null otherwise). The pinned file must be exactly that one.
   */
  importedWinwsSha256: string | null
}

/**
 * What the helper task will run. Zapret is optional: without a winws.exe in the Zapret folder the
 * task carries no pin and the helper does everything except start the bypass. When the import
 * recorded a hash, the file on disk must still match it (a swapped file is refused, not pinned).
 */
export function helperLaunchSpec(ctx: InstallContext): HelperLaunchSpec {
  const winws = winwsExePath(ctx.zapretDir)
  let zapretDir: string | null = null
  let winwsSha256: string | null = null
  if (fs.existsSync(winws)) {
    const actual = sha256File(winws)
    if (ctx.importedWinwsSha256 !== null && actual !== ctx.importedWinwsSha256) {
      throw new Error(
        t('main.helper.winwsChanged', { winws, imported: ctx.importedWinwsSha256.slice(0, 12), actual: actual.slice(0, 12) })
      )
    }
    zapretDir = ctx.zapretDir
    winwsSha256 = actual
  } else if (ctx.importedWinwsSha256 !== null) {
    throw new Error(t('main.helper.winwsMissing', { winws }))
  }
  return {
    exePath: ctx.execPath,
    appPath: ctx.isPackaged ? null : ctx.appPath,
    dataDir: ctx.dataDir,
    zapretDir,
    winwsSha256
  }
}

/**
 * Why the helper must not run from this exe, in plain words, or null when it may: the task runs the exe with
 * admin rights and no prompt, so a normal program able to change it (or its app files) would get admin rights.
 * The helper checks the same itself when it starts.
 */
export function installFolderProblem(
  execPath: string,
  appPath: string | null,
  read: (p: string) => string = readSddl,
  exists?: (p: string) => boolean,
  realPath?: (p: string) => string
): string | null {
  const hit = writableInstallPath(execPath, appPath, read, exists, realPath)
  return hit === null ? null : t('main.helper.unsafeFolder', { path: hit.path, who: hit.who })
}

/** Registers (or re-registers) the helper task: one UAC prompt. Says whether a winws.exe was pinned. */
export async function installHelper(ctx: InstallContext): Promise<{ winwsPinned: boolean }> {
  const problem = installFolderProblem(ctx.execPath, ctx.isPackaged ? null : ctx.appPath)
  if (problem !== null) throw new Error(problem)
  const spec = helperLaunchSpec(ctx)
  const xml = buildHelperTaskXml(spec, await currentUserSid())
  await runElevated(buildInstallScript(xml, randomNonce()))
  if (!(await isHelperTaskInstalled())) throw new Error(t('main.helper.taskMissing'))
  return { winwsPinned: spec.winwsSha256 !== null }
}

export async function uninstallHelper(): Promise<void> {
  await runElevated(buildUninstallScript())
  if (await isHelperTaskInstalled()) throw new Error(t('main.helper.taskStillThere'))
}
