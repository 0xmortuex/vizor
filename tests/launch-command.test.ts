/** Play from Vizor: the launch command per store, built only from stored or detected data. */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectInstalledGames, type DetectFs } from '../src/main/library/detect'
import { loadPresets } from '../src/main/library/presets'
import { buildLaunchCommand, findRiotClient, verifyAction, type LaunchFacts } from '../src/main/launch/command'
import { resolveLaunch, type ResolveDeps } from '../src/main/launch/launcher'
import { commandText } from '../src/shared/launch'
import type { DetectedGame, DetectionResult } from '../src/shared/types'
import type { GamePreset } from '../src/shared/preset-schema'
import type { GameProfile } from '../src/shared/schemas'

const det = (over: Partial<DetectedGame>): DetectedGame => ({ presetId: 'x', launcher: 'steam', installDir: 'D:\\Games\\X', matchedBy: 'steam-app-id', foundAs: 'X', exeHint: null, ...over })

function facts(over: Partial<LaunchFacts>): LaunchFacts {
  return { game: { id: 'g', name: 'Game', exe: 'Game.exe', presetId: 'x' }, preset: null, detected: null, unmatchedSteam: null, pickedExe: null, exeInFolder: null, riotClient: null, ...over }
}

describe('launch command per store', () => {
  it('Steam: the preset\'s app id when the game was found in Steam', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'cs2', steamAppId: 730, platforms: ['steam'] }, detected: det({ presetId: 'cs2' }), exeInFolder: 'D:\\Games\\X\\cs2.exe' }))
    expect(c).toEqual({ method: 'steam', source: 'steam-app-id', target: 'steam://rungameid/730', args: [], cwd: null })
  })

  it('Steam: a game not found on this PC still uses its preset\'s Steam app', () => {
    expect(buildLaunchCommand(facts({ preset: { id: 'cs2', steamAppId: 730, platforms: ['steam'] } }))?.target).toBe('steam://rungameid/730')
  })

  it('Steam app id is not used when the game was found in another store', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'cod', steamAppId: 1938090, platforms: ['steam', 'battle-net'] }, detected: det({ launcher: 'battle-net' }) }))
    expect(c).toBeNull()
  })

  it('Steam: a basic profile uses the Steam app it was made for', () => {
    const c = buildLaunchCommand(facts({ unmatchedSteam: { appId: 4000, name: 'Garry\'s Mod', installDir: 'D:\\S\\GarrysMod' } }))
    expect(c).toMatchObject({ method: 'steam', source: 'steam-unmatched', target: 'steam://rungameid/4000' })
  })

  it('Epic: the manifest\'s AppName', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'fortnite', steamAppId: null, platforms: ['epic'] }, detected: det({ launcher: 'epic', epicAppName: 'Fortnite' }) }))
    expect(c).toEqual({ method: 'epic', source: 'epic-manifest', target: 'com.epicgames.launcher://apps/Fortnite?action=launch', args: [], cwd: null })
  })

  it('Epic without an AppName is never guessed: the program in the folder, or nothing', () => {
    const epic = { preset: { id: 'fortnite', steamAppId: null, platforms: ['epic'] as GamePreset['platforms'] }, detected: det({ launcher: 'epic' }) }
    expect(buildLaunchCommand(facts(epic))).toBeNull()
    expect(buildLaunchCommand(facts({ ...epic, exeInFolder: 'E:\\Epic\\Fortnite\\FortniteLauncher.exe' }))).toMatchObject({ method: 'exe', cwd: 'E:\\Epic\\Fortnite' })
  })

  it('Riot: the Riot Client with the product and patchline', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'valorant', steamAppId: null, platforms: ['riot-client'] }, detected: det({ launcher: 'riot' }), riotClient: 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe' }))
    expect(c).toEqual({ method: 'riot', source: 'riot-client', target: 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe', args: ['--launch-product=valorant', '--launch-patchline=live'], cwd: 'C:\\Riot Games\\Riot Client' })
    expect(c && commandText(c)).toBe('"C:\\Riot Games\\Riot Client\\RiotClientServices.exe" --launch-product=valorant --launch-patchline=live')
  })

  it('Riot without the client installed: nothing is guessed', () => {
    expect(buildLaunchCommand(facts({ preset: { id: 'valorant', steamAppId: null, platforms: ['riot-client'] }, detected: det({ launcher: 'riot' }) }))).toBeNull()
  })

  it('Roblox: its player in the Versions folder, started in that folder', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'roblox', steamAppId: null, platforms: ['roblox'] }, detected: det({ launcher: 'roblox' }), exeInFolder: 'C:\\Users\\a\\AppData\\Local\\Roblox\\Versions\\version-1\\RobloxPlayerBeta.exe' }))
    expect(c).toEqual({ method: 'exe', source: 'install-folder', target: 'C:\\Users\\a\\AppData\\Local\\Roblox\\Versions\\version-1\\RobloxPlayerBeta.exe', args: [], cwd: 'C:\\Users\\a\\AppData\\Local\\Roblox\\Versions\\version-1' })
  })

  it('a program the owner picked wins over everything', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'cs2', steamAppId: 730, platforms: ['steam'] }, pickedExe: 'D:\\Mine\\Game.exe' }))
    expect(c).toEqual({ method: 'exe', source: 'picked', target: 'D:\\Mine\\Game.exe', args: [], cwd: 'D:\\Mine' })
  })

  it('nothing known: null (the page asks for the program)', () => {
    expect(buildLaunchCommand(facts({}))).toBeNull()
  })
})

describe('finding the Riot Client', () => {
  const env = { ProgramData: 'C:\\ProgramData', SystemDrive: 'C:' }
  it('reads the install path from RiotClientInstalls.json, only when the file exists', () => {
    const r = findRiotClient(
      (f) => (f.endsWith('RiotClientInstalls.json') ? JSON.stringify({ rc_default: 'E:/Riot/Riot Client/RiotClientServices.exe' }) : null),
      (p) => p === 'E:\\Riot\\Riot Client\\RiotClientServices.exe',
      env
    )
    expect(r).toEqual({ path: 'E:\\Riot\\Riot Client\\RiotClientServices.exe', problem: null })
  })
  it('falls to the standard folder and reports a broken file', () => {
    const r = findRiotClient(() => '{nope', (p) => p === 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe', env)
    expect(r.path).toBe('C:\\Riot Games\\Riot Client\\RiotClientServices.exe')
    expect(r.problem).toMatch(/RiotClientInstalls\.json/)
  })
  it('no client: null', () => {
    expect(findRiotClient(() => null, () => false, env).path).toBeNull()
  })
})

describe('resolving a game from the library data', () => {
  const detection = (over: Partial<DetectionResult>): DetectionResult => ({
    at: '',
    steam: { path: null, source: 'none', libraries: [], installedApps: 0, skippedNonGames: 0 },
    launchers: [],
    games: [],
    unmatchedSteamApps: [],
    problems: [],
    ...over
  })
  const game = (over: Partial<GameProfile>): GameProfile =>
    ({ id: 'g', name: 'Game', exe: 'Game.exe', bypassProfileId: null, boost: { enabled: false, auto: false, closeApps: [], suspendApps: [], raisePriority: false, powerPlan: 'none', relaunchClosed: false }, gammaPreset: 'off', overlay: false, ...over }) as GameProfile
  const deps = (d: DetectionResult, over: Partial<ResolveDeps> = {}): ResolveDeps => ({
    preset: () => null,
    detection: async () => d,
    exePathInFolder: () => null,
    readText: () => null,
    isFile: () => false,
    env: {},
    ...over
  })

  it('a basic profile is linked to its Steam app by name', async () => {
    const d = detection({ unmatchedSteamApps: [{ appId: 4000, name: 'Garry\'s Mod', installDir: 'D:\\x' }] })
    const r = await resolveLaunch(deps(d), game({ name: 'garry\'s mod', presetId: 'generic-any-game' }), null)
    expect(r.command?.target).toBe('steam://rungameid/4000')
  })

  it('a hand-made profile with nothing stored is unknown', async () => {
    const r = await resolveLaunch(deps(detection({})), game({}), null)
    expect(r.command).toBeNull()
  })

  it('Riot: the client is looked up only for a Riot game', async () => {
    const looked: string[] = []
    const d = detection({ games: [det({ presetId: 'valorant', launcher: 'riot' })] })
    const r = await resolveLaunch(
      deps(d, {
        preset: () => ({ id: 'valorant', steamAppId: null, platforms: ['riot-client'] }) as GamePreset,
        readText: (f) => {
          looked.push(f)
          return null
        },
        isFile: (p) => p === 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe',
        env: { SystemDrive: 'C:', ProgramData: 'C:\\ProgramData' }
      }),
      game({ presetId: 'valorant', exe: 'VALORANT-Win64-Shipping.exe' }),
      null
    )
    expect(r.command?.method).toBe('riot')
    expect(looked).toEqual(['C:\\ProgramData\\Riot Games\\RiotClientInstalls.json'])
  })
})

describe('Epic detection keeps the AppName for Play', () => {
  const presets = loadPresets(path.join(__dirname, '..', 'resources', 'game-presets')).presets
  const epicDir = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'
  const install = 'C:\\Program Files\\Epic Games\\Fortnite'
  const run = (manifest: Record<string, unknown>): DetectedGame | undefined => {
    const fs: DetectFs = {
      readText: (f) => (f === `${epicDir}\\A.item` ? JSON.stringify(manifest) : null),
      isDir: (p) => p === epicDir || p === install,
      isFile: () => false,
      listDir: (p) => (p === epicDir ? ['A.item'] : []),
      fileSize: () => 0
    }
    return detectInstalledGames(presets, { fs, env: { ProgramData: 'C:\\ProgramData' }, steamPathFromRegistry: null }).games.find((g) => g.presetId === 'fortnite')
  }
  it('reads AppName from the manifest', () => {
    expect(run({ DisplayName: 'Fortnite', InstallLocation: install, AppName: 'Fortnite' })?.epicAppName).toBe('Fortnite')
  })
  it('an AppName that is not a plain id is not kept', () => {
    expect(run({ DisplayName: 'Fortnite', InstallLocation: install, AppName: 'x?y=1&z' })?.epicAppName).toBeNull()
    expect(run({ DisplayName: 'Fortnite', InstallLocation: install })?.epicAppName).toBeNull()
  })
})

// verify: begin
describe('verify game files: the launcher\'s repair', () => {
  it('Steam: steam://validate/<appid>', () => {
    const c = buildLaunchCommand(facts({ preset: { id: 'x', steamAppId: 1245620, platforms: ['steam'] }, detected: det({ launcher: 'steam' }) }))
    expect(verifyAction(c)).toEqual({ launcher: 'Steam', mode: 'verify', url: 'steam://validate/1245620' })
    expect(verifyAction(buildLaunchCommand(facts({ detected: null, unmatchedSteam: { appId: 730, name: 'CS2', installDir: 'D:\\CS2' } })))?.url).toBe('steam://validate/730')
  })

  it('Epic: its library (no verify link), the owner presses Verify there', () => {
    const c = buildLaunchCommand(facts({ detected: det({ launcher: 'epic', epicAppName: 'Fortnite' }) }))
    expect(verifyAction(c)).toEqual({ launcher: 'Epic Games Launcher', mode: 'library', url: 'com.epicgames.launcher://library' })
  })

  it('unknown launcher, a program in a folder, Riot, or nothing: no action', () => {
    expect(verifyAction(null)).toBeNull()
    expect(verifyAction(buildLaunchCommand(facts({ detected: det({ launcher: 'battle-net' }), exeInFolder: 'D:\\Games\\X\\Game.exe' })))).toBeNull()
    expect(verifyAction(buildLaunchCommand(facts({ preset: { id: 'valorant', steamAppId: null, platforms: [] }, detected: det({ launcher: 'riot' }), riotClient: 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe' })))).toBeNull()
  })
})
// verify: end
