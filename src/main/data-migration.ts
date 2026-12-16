/**
 * Opens data.json and brings an older file up to the current version.
 *
 * Version 1 (before the game library) becomes version 2 by adding an empty `library` section.
 * Version 2 becomes version 3 by adding the crosshair section: default crosshair settings and an
 * empty list of saved crosshairs. Version 3 becomes version 4 by folding the built-in Discord bypass
 * profile into the one default profile (the Roblox preset, which gets Discord through as well): see
 * migrateV3ToV4. An older file goes through every step at once.
 *
 * Before anything is rewritten, the old file is copied byte for byte to `data.json.v<N>.bak`
 * (N = the version the file had; never overwritten: a second backup gets a time stamp), and the
 * copy is checked. If anything fails the original file is left alone and the error is raised.
 */
import fs from 'node:fs'
import { t } from './i18n'
import {
  APP_DATA_VERSION,
  appDataSchema,
  appDataV1Schema,
  appDataV2Schema,
  appDataV3Schema,
  DEFAULT_CROSSHAIR_SETTINGS,
  type AppData,
  type AppDataV1,
  type AppDataV2,
  type AppDataV3
} from '../shared/schemas'
import { DEFAULT_BYPASS_PROFILE_ID, DEFAULT_BYPASS_PROFILE_NAME, REMOVED_DISCORD_PROFILE_ID } from '../shared/zapret'
import { ROBLOX_PRESET_ARGS } from './bypass/winws-args'
import { InvalidDataFileError, parseWithSchema, writeJsonFile } from './json-file'

export interface LoadedAppData {
  data: AppData
  /** Version the file had before it was migrated, or null when it was already current. */
  migratedFrom: number | null
  backupPath: string | null
}

export function migrateV1ToV2(v1: AppDataV1): AppDataV2 {
  return appDataV2Schema.parse({ ...v1, version: 2, library: { confirmedExes: {} } })
}

export function migrateV2ToV3(v2: AppDataV2): AppDataV3 {
  return appDataV3Schema.parse({
    ...v2,
    version: 3,
    settings: { ...v2.settings, crosshair: { ...DEFAULT_CROSSHAIR_SETTINGS } },
    crosshairs: []
  })
}

/**
 * The built-in Discord profile goes; one default profile serves Roblox and Discord. When the file has no
 * Roblox profile yet, the Discord one is replaced in its place by the Roblox preset (built in, as the Discord
 * one was); games that used the Discord profile now use the default one. A profile the owner made is never
 * removed (only the built-in "discord" goes), and the preset's stock name "Roblox" becomes "Roblox + Discord".
 */
export function migrateV3ToV4(v3: AppDataV3): AppData {
  const discord = v3.bypassProfiles.find((p) => p.id === REMOVED_DISCORD_PROFILE_ID && p.builtIn)
  const hasDefault = v3.bypassProfiles.some((p) => p.id === DEFAULT_BYPASS_PROFILE_ID)
  const preset = { id: DEFAULT_BYPASS_PROFILE_ID, name: DEFAULT_BYPASS_PROFILE_NAME, args: [...ROBLOX_PRESET_ARGS], builtIn: true }
  const bypassProfiles = v3.bypassProfiles
    .flatMap((p) => (p !== discord ? [p] : hasDefault ? [] : [preset]))
    .map((p) => (p.id === DEFAULT_BYPASS_PROFILE_ID && p.name === 'Roblox' ? { ...p, name: DEFAULT_BYPASS_PROFILE_NAME } : p))
  const games = discord ? v3.games.map((g) => (g.bypassProfileId === REMOVED_DISCORD_PROFILE_ID ? { ...g, bypassProfileId: DEFAULT_BYPASS_PROFILE_ID } : g)) : v3.games
  return appDataSchema.parse({ ...v3, version: APP_DATA_VERSION, bypassProfiles, games })
}

/** A parsed file of an older version brought up to the current one. */
export function migrateToCurrent(old: AppDataV1 | AppDataV2 | AppDataV3): AppData {
  if (old.version === 1) return migrateToCurrent(migrateV1ToV2(old))
  if (old.version === 2) return migrateToCurrent(migrateV2ToV3(old))
  return migrateV3ToV4(old)
}

function backupPathFor(filePath: string, fromVersion: number, now: () => number): string {
  const first = `${filePath}.v${fromVersion}.bak`
  return fs.existsSync(first) ? `${filePath}.v${fromVersion}-${now()}.bak` : first
}

/** Missing file -> null. Unreadable, unknown version or invalid -> InvalidDataFileError. */
export function loadAppData(filePath: string, now: () => number = Date.now): LoadedAppData | null {
  let bytes: Buffer
  try {
    bytes = fs.readFileSync(filePath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch (err) {
    throw new InvalidDataFileError(filePath, t('main.data.notJson', { error: (err as Error).message }))
  }
  const version = typeof raw === 'object' && raw !== null ? (raw as { version?: unknown }).version : undefined
  if (version !== 1 && version !== 2 && version !== 3) {
    return { data: parseWithSchema(filePath, raw, appDataSchema), migratedFrom: null, backupPath: null }
  }

  const next = migrateToCurrent(parseWithSchema(filePath, raw, version === 1 ? appDataV1Schema : version === 2 ? appDataV2Schema : appDataV3Schema))
  const backup = backupPathFor(filePath, version, now)
  fs.copyFileSync(filePath, backup, fs.constants.COPYFILE_EXCL)
  if (!fs.readFileSync(backup).equals(bytes)) {
    throw new Error(t('main.data.backupMismatch', { backup, file: filePath }))
  }
  writeJsonFile(filePath, next)
  return { data: next, migratedFrom: version, backupPath: backup }
}
