/**
 * Starting a game for real (a store URL through Windows, or the program in its own folder), the
 * safe-mode stand-in that only logs, and reading the facts the launch command is built from.
 */
import { spawn } from 'node:child_process'
import { BASIC_PROFILE_PRESET_ID } from '../../shared/library'
import { commandText, type LaunchCommand } from '../../shared/launch'
import type { GamePreset } from '../../shared/preset-schema'
import type { GameProfile } from '../../shared/schemas'
import type { DetectionResult } from '../../shared/types'
import { buildLaunchCommand, findRiotClient, RIOT_PRODUCTS } from './command'
import type { Launcher } from './service'

/** Store URLs go to Windows (Steam, the Epic Games Launcher); a program is started in its own folder, detached from Vizor. */
export function realLauncher(openExternal: (url: string) => Promise<void>): Launcher {
  return {
    fake: false,
    async start(c: LaunchCommand): Promise<void> {
      if (c.method === 'steam' || c.method === 'epic') {
        await openExternal(c.target)
        return
      }
      await new Promise<void>((resolve, reject) => {
        const child = spawn(c.target, c.args, { cwd: c.cwd ?? undefined, detached: true, stdio: 'ignore', windowsHide: false })
        child.once('error', reject)
        child.once('spawn', () => {
          child.unref()
          resolve()
        })
      })
    }
  }
}

/** Safe mode: nothing is started; the command is only written to the log. */
export function fakeLauncher(log: (line: string) => void): Launcher {
  return {
    fake: true,
    async start(c: LaunchCommand): Promise<void> {
      log(`[safe mode] launch: would start ${commandText(c)}`)
    }
  }
}

export interface ResolveDeps {
  preset: (id: string) => GamePreset | null
  detection: () => Promise<DetectionResult>
  exePathInFolder: (presetId: string, exe: string) => string | null
  readText: (file: string) => string | null
  isFile: (p: string) => boolean
  env: Readonly<Record<string, string | undefined>>
}

/** Gathers what is stored or found on disk for this game and builds the command (null = not known). */
export async function resolveLaunch(d: ResolveDeps, game: GameProfile, pickedExe: string | null): Promise<{ command: LaunchCommand | null; notes: string[] }> {
  const notes: string[] = []
  const presetId = game.presetId ?? null
  const preset = presetId ? d.preset(presetId) : null
  const detection = await d.detection()
  const detected = presetId ? (detection.games.find((g) => g.presetId === presetId) ?? null) : null
  // A basic profile is linked to its Steam app by name, as the Library page does.
  const unmatchedSteam = presetId === BASIC_PROFILE_PRESET_ID ? (detection.unmatchedSteamApps.find((a) => a.name.toLowerCase() === game.name.toLowerCase()) ?? null) : null
  let riotClient: string | null = null
  if (detected?.launcher === 'riot' && preset && RIOT_PRODUCTS[preset.id]) {
    const r = findRiotClient(d.readText, d.isFile, d.env)
    riotClient = r.path
    if (r.problem) notes.push(r.problem)
  }
  const exeInFolder = presetId && detected ? d.exePathInFolder(presetId, game.exe) : null
  const command = buildLaunchCommand({ game, preset, detected, unmatchedSteam, pickedExe, exeInFolder, riotClient })
  return { command, notes }
}
