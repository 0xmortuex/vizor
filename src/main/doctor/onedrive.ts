/**
 * OneDrive guard: one Doctor row about game install and save folders that lie inside a OneDrive folder.
 * Pure: the reader in app.ts passes the environment, the folders and whether OneDrive.exe runs.
 */
import path from 'node:path'
import type { DoctorCheck } from '../../shared/doctor'
import { t } from '../i18n'

export interface OneDriveGame {
  name: string
  /** Install and save folders, full paths. */
  folders: readonly string[]
}

export interface OneDriveFindings {
  /** Distinct folders inside OneDrive. */
  folders: number
  /** Games with at least one such folder, in the order given. */
  games: string[]
}

const ENV_KEYS = ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial'] as const
const MAX_NAMED = 3

const key = (p: string): string => path.win32.normalize(p).replace(/\\+$/, '').toLowerCase()

/** The OneDrive folders Windows names in the environment; unset ones left out, the same folder once. */
export function oneDriveRoots(env: Readonly<Record<string, string | undefined>>): string[] {
  const out = new Map<string, string>()
  for (const k of ENV_KEYS) {
    const v = env[k]
    if (v && !out.has(key(v))) out.set(key(v), v)
  }
  return [...out.values()]
}

/** True when folder is root or lies below it (Windows paths, case ignored). */
export function insideFolder(folder: string, root: string): boolean {
  const rel = path.win32.relative(key(root), key(folder))
  return rel === '' || (rel !== '..' && !rel.startsWith('..\\') && !path.win32.isAbsolute(rel))
}

export function findInOneDrive(roots: readonly string[], games: readonly OneDriveGame[]): OneDriveFindings {
  const folders = new Set<string>()
  const names: string[] = []
  for (const g of games) {
    const hit = g.folders.filter((f) => roots.some((r) => insideFolder(f, r)))
    for (const f of hit) folders.add(key(f))
    if (hit.length > 0 && !names.includes(g.name)) names.push(g.name)
  }
  return { folders: folders.size, games: names }
}

/**
 * The row: warn while OneDrive runs and folders are inside it; passed (info) while it is closed.
 * savesChecked false: the save list is not loaded, so an empty result says nothing about save folders.
 */
export function oneDriveCheck(f: OneDriveFindings, oneDriveRunning: boolean, savesChecked: boolean): DoctorCheck {
  const base = { id: 'onedrive', group: 'system' as const }
  if (f.folders === 0 && !savesChecked) return { ...base, title: t('doctor.onedrive.titleOk'), status: 'pass', info: true, detail: t('doctor.onedrive.clearNoSaves'), todo: null }
  if (f.folders === 0) return { ...base, title: t('doctor.onedrive.titleOk'), status: 'pass', detail: t('doctor.onedrive.clear'), todo: null }
  const shown = f.games.slice(0, MAX_NAMED).join(', ')
  const more = f.games.length - MAX_NAMED
  const games = more > 0 ? t('doctor.checks.listMore', { items: shown, count: more }) : shown
  if (!oneDriveRunning) return { ...base, title: t('doctor.onedrive.titleOk'), status: 'pass', info: true, detail: t('doctor.onedrive.closed', { count: f.folders, games }), todo: null }
  return { ...base, title: t('doctor.onedrive.title'), status: 'warn', detail: t('doctor.onedrive.syncing', { count: f.folders, games }), todo: t('doctor.onedrive.todo') }
}
