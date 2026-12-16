/**
 * Builds the command that starts a game, only from what Vizor already stores or read from disk:
 * the preset's Steam app id, the Steam app found without a preset, the Epic manifest's AppName, the
 * Riot Client that is installed, the game's program in its install folder, or a program the owner
 * picked. Nothing is guessed: when none of these is known, the answer is null and the page asks the
 * owner to pick the game's program.
 */
import path from 'node:path'
import type { GamePreset } from '../../shared/preset-schema'
import type { DetectedGame, UnmatchedSteamApp } from '../../shared/types'
import type { LaunchCommand, VerifyAction } from '../../shared/launch'

const win = path.win32

/**
 * Riot's own product ids for `--launch-product` (the ones the Riot Client's shortcuts use).
 * Teamfight Tactics is played in the League of Legends client.
 */
export const RIOT_PRODUCTS: Readonly<Record<string, string>> = {
  valorant: 'valorant',
  'league-of-legends': 'league_of_legends',
  'teamfight-tactics': 'league_of_legends'
}

/** An Epic AppName is a plain id ("Fortnite", "a1b2c3..."). Anything else is not used. */
export const EPIC_APP_NAME = /^[A-Za-z0-9._-]{1,120}$/

export interface LaunchFacts {
  game: { id: string; name: string; exe: string; presetId?: string | null }
  preset: Pick<GamePreset, 'id' | 'steamAppId' | 'platforms'> | null
  /** Where detection found the preset's game, when it did. */
  detected: DetectedGame | null
  /** The Steam app (without a preset) a basic profile was made for: the Library links them by name. */
  unmatchedSteam: UnmatchedSteamApp | null
  /** The program the owner picked for this game. */
  pickedExe: string | null
  /** The game's own program (its watched name) found in the install folder: full path. */
  exeInFolder: string | null
  /** RiotClientServices.exe, when it exists. */
  riotClient: string | null
}

function exeCommand(file: string, source: LaunchCommand['source']): LaunchCommand {
  return { method: 'exe', source, target: file, args: [], cwd: win.dirname(file) }
}

export function buildLaunchCommand(f: LaunchFacts): LaunchCommand | null {
  if (f.pickedExe) return exeCommand(f.pickedExe, 'picked')
  const d = f.detected
  const appId = f.preset?.steamAppId ?? null
  // The store the game was found in decides. A game that was not found uses Steam when its preset lists a Steam app.
  if (appId !== null && Number.isInteger(appId) && appId > 0 && (d ? d.launcher === 'steam' : f.preset?.platforms.includes('steam') === true)) {
    return { method: 'steam', source: 'steam-app-id', target: `steam://rungameid/${appId}`, args: [], cwd: null }
  }
  if (!d && f.unmatchedSteam && Number.isInteger(f.unmatchedSteam.appId) && f.unmatchedSteam.appId > 0) {
    return { method: 'steam', source: 'steam-unmatched', target: `steam://rungameid/${f.unmatchedSteam.appId}`, args: [], cwd: null }
  }
  if (d?.launcher === 'epic' && d.epicAppName && EPIC_APP_NAME.test(d.epicAppName)) {
    return { method: 'epic', source: 'epic-manifest', target: `com.epicgames.launcher://apps/${encodeURIComponent(d.epicAppName)}?action=launch`, args: [], cwd: null }
  }
  const product = f.preset ? RIOT_PRODUCTS[f.preset.id] : undefined
  if (d?.launcher === 'riot' && product && f.riotClient) {
    return { method: 'riot', source: 'riot-client', target: f.riotClient, args: [`--launch-product=${product}`, '--launch-patchline=live'], cwd: win.dirname(f.riotClient) }
  }
  if (f.exeInFolder) return exeCommand(f.exeInFolder, 'install-folder')
  return null
}

// verify: begin
/**
 * The launcher's own repair for the game the command starts (build it without a picked program). Steam has a
 * verify URL; the Epic Games Launcher has none, so its library opens. Anything else: null (no button).
 */
export function verifyAction(c: LaunchCommand | null): VerifyAction | null {
  const steam = c?.method === 'steam' ? /^steam:\/\/rungameid\/(\d+)$/.exec(c.target) : null
  if (steam) return { launcher: 'Steam', mode: 'verify', url: `steam://validate/${steam[1]}` }
  if (c?.method === 'epic') return { launcher: 'Epic Games Launcher', mode: 'library', url: 'com.epicgames.launcher://library' }
  return null
}
// verify: end

/**
 * Where the Riot Client is: RiotClientInstalls.json (only its install paths are read), then the
 * standard folder. A path is used only when the file exists.
 */
export function findRiotClient(read: (file: string) => string | null, isFile: (p: string) => boolean, env: Readonly<Record<string, string | undefined>>): { path: string | null; problem: string | null } {
  const programData = env['ProgramData'] ?? 'C:\\ProgramData'
  const systemDrive = env['SystemDrive'] ?? 'C:'
  const candidates: string[] = []
  const file = win.join(programData, 'Riot Games', 'RiotClientInstalls.json')
  const text = read(file)
  let problem: string | null = null
  if (text !== null) {
    let j: unknown = null
    try {
      j = JSON.parse(text)
    } catch (err) {
      // Reported in the launch's step log; the standard folder is still looked at.
      problem = `${file}: ${(err as Error).message}`
    }
    if (typeof j === 'object' && j !== null) {
      for (const key of ['rc_default', 'rc_live']) {
        const v = (j as Record<string, unknown>)[key]
        if (typeof v === 'string' && /RiotClientServices\.exe$/i.test(v)) candidates.push(win.normalize(v.replace(/\//g, '\\')))
      }
    }
  }
  candidates.push(win.join(systemDrive, 'Riot Games', 'Riot Client', 'RiotClientServices.exe'))
  return { path: candidates.find((c) => isFile(c)) ?? null, problem }
}
