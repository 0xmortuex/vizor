/**
 * Keeps one Start menu shortcut for the installed/unpacked app, carrying the app's
 * AppUserModelID. With it, Windows groups the running window with the shortcut, so
 * "Pin to taskbar" pins Vizor (name, icon, this exe) instead of a bare
 * "Electron". Only the packaged app does this: a development run must never leave a
 * shortcut to node_modules\electron\dist\electron.exe behind.
 */
export interface ShortcutDetails {
  target: string
  cwd: string
  description: string
  icon: string
  iconIndex: number
  appUserModelId: string
}

export interface ShortcutShell {
  readShortcutLink(path: string): { target?: string; appUserModelId?: string }
  writeShortcutLink(path: string, operation: 'create' | 'update' | 'replace', details: ShortcutDetails): boolean
}

/** The folder of a Windows file path (everything before the last backslash or slash). */
function folderOf(file: string): string {
  const i = Math.max(file.lastIndexOf('\\'), file.lastIndexOf('/'))
  return i < 0 ? '' : file.slice(0, i)
}

export function desiredShortcut(execPath: string, appUserModelId: string, description: string): ShortcutDetails {
  return { target: execPath, cwd: folderOf(execPath), description, icon: execPath, iconIndex: 0, appUserModelId }
}

export type ShortcutOutcome = 'created' | 'updated' | 'unchanged'

/**
 * Make the shortcut at `lnkPath` match `want`. Throws when Windows refuses the write.
 * Nothing is created while the installer's own shortcut for all users (`installedLnk`) already fits: Start would list the app twice.
 */
export function ensureStartShortcut(
  shell: ShortcutShell,
  exists: (p: string) => boolean,
  lnkPath: string,
  want: ShortcutDetails,
  installedLnk?: string
): ShortcutOutcome {
  const read = (file: string): { target?: string; appUserModelId?: string } | null => {
    if (!exists(file)) return null
    try {
      return shell.readShortcutLink(file)
    } catch {
      return null // an unreadable shortcut is replaced below
    }
  }
  const fits = (s: { target?: string; appUserModelId?: string } | null): boolean =>
    s !== null && s.target?.toLowerCase() === want.target.toLowerCase() && s.appUserModelId === want.appUserModelId
  const current = read(lnkPath)
  if (fits(current)) return 'unchanged'
  const there = exists(lnkPath)
  if (!there && installedLnk !== undefined && fits(read(installedLnk))) return 'unchanged'
  const ok = shell.writeShortcutLink(lnkPath, there ? 'replace' : 'create', want) // 'replace' fails when there is no shortcut yet
  if (!ok) throw new Error(`Windows would not write the Start menu shortcut ${lnkPath}`)
  return current ? 'updated' : 'created'
}
