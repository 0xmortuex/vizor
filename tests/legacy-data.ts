/**
 * The data.json earlier versions created on a fresh install: the owner's Zapret folder, a Roblox game,
 * the "Roblox (owner preset)" bypass profile (built in) and a roblox.com ping target. New installs no
 * longer get this (see createDefaultData), but existing files keep it, so tests that exercise such a
 * store, and the tests proving it stays untouched, build it here. As it is after data.json version 4: the
 * built-in Discord profile it also had is gone (legacyDiscordProfile, for the files from before).
 */
import { ROBLOX_PRESET_ARGS } from '../src/main/bypass/winws-args'
import { createDefaultData } from '../src/main/store'
import type { AppData } from '../src/shared/schemas'

export const LEGACY_ZAPRET_DIR = 'C:\\zapret-v72.10'

export function legacyDefaultData(): AppData {
  const d = createDefaultData(LEGACY_ZAPRET_DIR)
  return {
    ...d,
    settings: {
      ...d.settings,
      pingTargets: [
        { id: 'cloudflare', label: 'Cloudflare 1.1.1.1', host: '1.1.1.1' },
        { id: 'google', label: 'Google 8.8.8.8', host: '8.8.8.8' },
        { id: 'discord', label: 'Discord', host: 'discord.com' },
        { id: 'roblox', label: 'Roblox', host: 'roblox.com' }
      ]
    },
    bypassProfiles: [{ id: 'roblox', name: 'Roblox (owner preset)', args: [...ROBLOX_PRESET_ARGS], builtIn: true }],
    games: [
      {
        id: 'roblox',
        name: 'Roblox',
        exe: 'RobloxPlayerBeta.exe',
        bypassProfileId: 'roblox',
        boost: {
          enabled: false,
          auto: false,
          closeApps: [],
          suspendApps: [],
          raisePriority: true,
          powerPlan: 'none',
          relaunchClosed: true
        },
        gammaPreset: 'off',
        overlay: false
      }
    ]
  }
}

/** The built-in Discord profile every data.json before version 4 had (its arguments as they shipped). */
export function legacyDiscordProfile(): AppData['bypassProfiles'][number] {
  return {
    id: 'discord',
    name: 'Discord',
    args: ['--wf-tcp=443', '--filter-tcp=443', '--hostlist=list.txt', '--dpi-desync=fake,split2', '--dpi-desync-split-pos=2', '--dpi-desync-split-seqovl=1', '--dpi-desync-fooling=md5sig'],
    builtIn: true
  }
}
