/**
 * dlpause: Steam and the Epic Games Launcher, READ ONLY.
 *
 * Steam keeps "Allow downloads during gameplay" in Steam\config\config.vdf (InstallConfigStore > Software >
 * Valve > Steam > AllowDownloadsDuringGameplay). Steam rewrites that file itself, so Vizor never edits it;
 * it only reads it to say whether Steam will keep downloading while a game runs. Epic offers no supported
 * way to pause its downloads from outside, so Vizor only says whether it is installed and running.
 */
import fs from 'node:fs'
import path from 'node:path'
import { steamAllowsDuringGameplay, type EpicInfo, type SteamInfo } from '../../shared/dlpause'
import { ExecError, runFile } from '../exec'
import { parseRegQuery } from '../boost2/logic'

export interface LauncherDeps {
  /** Steam's folder from HKCU\Software\Valve\Steam SteamPath, or null when Steam is not installed. */
  steamPath(): Promise<string | null>
  readText(file: string): Promise<string>
  exists(p: string): boolean
  /** Lower-case names of the running programs. */
  running(): Promise<Set<string>>
  /** %LOCALAPPDATA% */
  localAppData: string | null
  programFilesX86: string | null
}

export interface LauncherReader {
  read(): Promise<{ steam: SteamInfo; epic: EpicInfo }>
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function launcherReader(d: LauncherDeps): LauncherReader {
  return {
    async read() {
      const running = await d.running()
      let steam: SteamInfo
      const steamDir = await d.steamPath()
      if (steamDir === null) steam = { installed: false, running: running.has('steam.exe'), allowsDuringGameplay: null, problem: null }
      else {
        const file = path.join(steamDir, 'config', 'config.vdf')
        try {
          const allows = d.exists(file) ? steamAllowsDuringGameplay(await d.readText(file)) : false
          steam = { installed: true, running: running.has('steam.exe'), allowsDuringGameplay: allows, problem: null }
        } catch (err) {
          steam = { installed: true, running: running.has('steam.exe'), allowsDuringGameplay: null, problem: msg(err) }
        }
      }
      const epicDirs = [d.localAppData ? path.join(d.localAppData, 'EpicGamesLauncher') : null, d.programFilesX86 ? path.join(d.programFilesX86, 'Epic Games', 'Launcher') : null]
      const epic: EpicInfo = { installed: epicDirs.some((p) => p !== null && d.exists(p)), running: running.has('epicgameslauncher.exe') }
      return { steam, epic }
    }
  }
}

export function realLauncherDeps(steamPath: () => Promise<string | null>, running: () => Promise<Set<string>>): LauncherDeps {
  return {
    steamPath,
    readText: (file) => fs.promises.readFile(file, 'utf8'),
    exists: (p) => fs.existsSync(p),
    running,
    localAppData: process.env['LOCALAPPDATA'] ?? null,
    programFilesX86: process.env['ProgramFiles(x86)'] ?? null
  }
}

/** Steam's folder from the registry (read only). reg.exe exits 1 when Steam never set it: not installed. */
export async function readSteamPath(): Promise<string | null> {
  try {
    const { stdout } = await runFile('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], 10000)
    const r = parseRegQuery(stdout, 'SteamPath')
    return r.present && typeof r.data === 'string' && r.data !== '' ? path.normalize(r.data) : null
  } catch (err) {
    if (err instanceof ExecError && err.exitCode === 1) return null
    throw err
  }
}

/** Safe mode: a made-up Steam that keeps downloading while you play, and Epic installed but closed. */
export function fixtureLauncherReader(): LauncherReader {
  return {
    read: async () => ({
      steam: { installed: true, running: true, allowsDuringGameplay: true, problem: null },
      epic: { installed: true, running: false }
    })
  }
}
