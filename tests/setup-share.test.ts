import { describe, expect, it } from 'vitest'
import { packCodeBody, unpackCodeBody } from '../src/main/runcard/codec'
import { decodeSetup, encodeSetup, SetupShareError } from '../src/main/setup-share/codec'
import { PRESETS } from '../src/shared/boost2'
import { emptyProfile, type ProfileSettings } from '../src/shared/profiles'
import type { GameProfile } from '../src/shared/schemas'
import { buildSharedSetup, MAX_SETUP_CODE_CHARS, SETUP_CODE_PREFIX, type SharedSetup } from '../src/shared/setup-share'

const competitive = [...(PRESETS.find((p) => p.id === 'competitive')?.tweaks ?? [])]

const game: GameProfile = {
  id: 'valorant',
  name: 'VALORANT',
  exe: 'VALORANT-Win64-Shipping.exe',
  bypassProfileId: 'my-secret-bypass',
  boost: { enabled: true, auto: false, closeApps: ['SecretChat.exe'], suspendApps: ['HiddenTool.exe'], raisePriority: true, powerPlan: 'high', relaunchClosed: true },
  gammaPreset: 'light',
  overlay: true,
  presetId: 'valorant'
}

const profile: ProfileSettings = {
  ...emptyProfile(),
  resolution: { width: 1440, height: 1080 },
  filter: { kind: 'look', look: 'vivid' },
  mic: 'Broadcast',
  output: { id: '{0.0.0.00000000}.{device-guid-1234}', name: 'Headset (Private Device)' }
}

const boost = { tweaks: competitive, backgroundApps: ['Discord.exe', 'chrome.exe'], auto: true, exePath: 'C:\\Users\\someone\\Games\\VALORANT.exe' }

function codeOf(raw: unknown): string {
  return SETUP_CODE_PREFIX + packCodeBody(JSON.stringify(raw))
}

function setup(): SharedSetup {
  return buildSharedSetup(game, boost, profile)
}

describe('share a game setup', () => {
  it('round-trips through a short code', () => {
    const s = setup()
    expect(s).toEqual({
      game: 'VALORANT',
      libraryId: 'valorant',
      preset: 'competitive',
      tweaks: competitive,
      backgroundApps: ['discord.exe', 'chrome.exe'],
      overlay: true,
      gamma: 'light',
      resolution: { width: 1440, height: 1080 },
      filter: { kind: 'look', look: 'vivid' }
    })
    const code = encodeSetup(s)
    expect(code.startsWith('VIZOR-GS1-')).toBe(true)
    expect(code.length).toBeLessThan(400)
    expect(decodeSetup(code)).toEqual(s)
    expect(decodeSetup(`  ${code.slice(0, 30)}\n${code.slice(30)}  `)).toEqual(s)
  })

  it('never carries the exe path, devices, bypass, mic or closed apps', () => {
    const code = encodeSetup(setup())
    const json = unpackCodeBody(code.slice(SETUP_CODE_PREFIX.length), 4096, (p) => new Error(p))
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(['backgroundApps', 'filter', 'game', 'gamma', 'libraryId', 'overlay', 'preset', 'resolution', 'tweaks'])
    for (const secret of ['Users', 'someone', 'device-guid', 'Private Device', 'my-secret-bypass', 'SecretChat', 'HiddenTool', 'Shipping', 'Broadcast', 'exePath', 'mic', 'output', 'closeApps']) {
      expect(json).not.toContain(secret)
    }
  })

  it('leaves out a custom gamma and a saved picture profile', () => {
    const s = buildSharedSetup({ ...game, gammaPreset: 'custom' }, boost, { ...profile, filter: { kind: 'profile', name: 'My own colours' } })
    expect(s.gamma).toBeNull()
    expect(s.filter).toBeNull()
    expect(decodeSetup(encodeSetup(s))).toEqual(s)
  })

  it('refuses a corrupted, cut-off, bad-CRC or oversized code', () => {
    const code = encodeSetup(setup())
    const i = SETUP_CODE_PREFIX.length + 5
    const flipped = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1)
    expect(() => decodeSetup(flipped)).toThrow(SetupShareError)
    expect(() => decodeSetup(code.slice(0, SETUP_CODE_PREFIX.length + 3))).toThrow(SetupShareError)
    expect(() => decodeSetup(code.slice(0, -4))).toThrow(SetupShareError)
    expect(() => decodeSetup(code + '!')).toThrow(/characters/)
    expect(() => decodeSetup(SETUP_CODE_PREFIX + 'A'.repeat(MAX_SETUP_CODE_CHARS))).toThrow(/never over/)
    expect(() => decodeSetup('')).toThrow(/empty/)
    expect(() => decodeSetup(code.replace('VIZOR-GS1-', 'VIZOR-RC1-'))).toThrow(/not a setup code/)
    // small code, large content: refused when unpacked
    expect(() => decodeSetup(codeOf({ ...setup(), game: 'x'.repeat(10000) }))).toThrow(/unpacked/)
  })

  it('refuses unknown fields and values outside the allow-lists', () => {
    const s = setup()
    expect(() => decodeSetup(codeOf({ ...s, exePath: 'C:\\Games\\x.exe' }))).toThrow(SetupShareError)
    expect(() => decodeSetup(codeOf({ ...s, closeApps: ['a.exe'] }))).toThrow(/closeApps/)
    expect(() => decodeSetup(codeOf({ ...s, filter: { kind: 'profile', name: 'x' } }))).toThrow(SetupShareError)
    expect(() => decodeSetup(codeOf({ ...s, tweaks: [...s.tweaks, 'evil.tweak'] }))).toThrow(SetupShareError)
    expect(() => decodeSetup(codeOf({ ...s, backgroundApps: ['notepad.exe'] }))).toThrow(/allowed background app/)
    expect(() => decodeSetup(codeOf({ ...s, backgroundApps: ['..\\x\\chrome.exe'] }))).toThrow(SetupShareError)
    expect(() => decodeSetup(codeOf({ ...s, preset: 'safe' }))).toThrow(/preset/)
    expect(() => decodeSetup(codeOf({ ...s, gamma: 'custom' }))).toThrow(SetupShareError)
    expect(() => decodeSetup(codeOf({ ...s, game: 'C:\\Users\\me' }))).toThrow(/file path/)
    expect(() => decodeSetup(SETUP_CODE_PREFIX + packCodeBody('not json'))).toThrow(/not valid/)
  })
})
