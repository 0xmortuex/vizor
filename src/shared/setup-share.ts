/**
 * Share a game's setup: one game's boost (preset, tweaks, background apps), overlay, gamma, resolution and
 * picture filter as a short code, `VIZOR-GS1-` + base64url(deflate(setup JSON) + CRC-16), made and read in
 * src/main/setup-share/codec.ts.
 *
 * Privacy: the setup has a FIXED set of fields and none of them can hold a path, a device, a bypass
 * profile, the microphone or the names of programs the boost closes. Background apps can only be names from
 * BACKGROUND_ALLOW_LIST. Reading a code refuses any other field.
 *
 * Importing shows the setup first; nothing is written until the person confirms (`setupShare:apply`, which
 * reads the code again in the main process).
 *
 * Pure module: the main process and the renderer use the same code.
 */
import { z } from 'zod'
import { BACKGROUND_ALLOW_LIST, matchingPreset, presetIdSchema, TWEAK_IDS, tweakIdSchema, type GameAdvancedConfig } from './boost2'
import type { Translate } from './i18n'
import { PROFILE_LOOKS, type ProfileSettings } from './profiles'
import { exeNameSchema, idSchema, type GameProfile } from './schemas'
import { resolutionSizeSchema } from './screen'

export const SETUP_CODE_PREFIX = 'VIZOR-GS1-'
/** A code longer than this is refused when made and when read (a real setup is a few hundred characters). */
export const MAX_SETUP_CODE_CHARS = 2048
/** The unpacked JSON of a code is never larger than this. */
export const MAX_SETUP_JSON_BYTES = 4096

const SHARED_GAMMAS = ['off', 'light', 'strong'] as const

export const sharedSetupSchema = z
  .object({
    /** The game's name, shown in the preview only. */
    game: z.string().min(1).max(60),
    /** The library preset the game was made from, so the importer's matching game is suggested. */
    libraryId: idSchema.nullable(),
    /** The boost preset the tweaks equal, or null for a custom mix (checked against the tweaks). */
    preset: presetIdSchema.nullable(),
    tweaks: z.array(tweakIdSchema).max(TWEAK_IDS.length),
    /** Only names from BACKGROUND_ALLOW_LIST, lower case. */
    backgroundApps: z.array(exeNameSchema).max(BACKGROUND_ALLOW_LIST.length),
    overlay: z.boolean(),
    /** null: the game uses the sharer's own custom gamma, which is not shared. */
    gamma: z.enum(SHARED_GAMMAS).nullable(),
    /** null: "Don't change". */
    resolution: resolutionSizeSchema.nullable(),
    /** null: "Don't change". A saved picture profile is the sharer's own and is never shared. */
    filter: z
      .union([z.object({ kind: z.literal('off') }).strict(), z.object({ kind: z.literal('look'), look: z.enum(PROFILE_LOOKS) }).strict()])
      .nullable()
  })
  .strict()
  .superRefine((s, ctx) => {
    if (new Set(s.tweaks).size !== s.tweaks.length) ctx.addIssue({ code: 'custom', path: ['tweaks'], message: 'a tweak is listed twice' })
    if (s.preset !== matchingPreset(s.tweaks)) ctx.addIssue({ code: 'custom', path: ['preset'], message: 'does not match the tweaks' })
    const allowed = new Set(BACKGROUND_ALLOW_LIST)
    const bad = s.backgroundApps.find((n) => !allowed.has(n))
    if (bad !== undefined) ctx.addIssue({ code: 'custom', path: ['backgroundApps'], message: `"${bad}" is not an allowed background app` })
    if (new Set(s.backgroundApps).size !== s.backgroundApps.length) ctx.addIssue({ code: 'custom', path: ['backgroundApps'], message: 'an app is listed twice' })
  })
export type SharedSetup = z.infer<typeof sharedSetupSchema>

/** The shareable part of one game's setup. Anything that is not in the schema is never read from the inputs. */
export function buildSharedSetup(
  game: Pick<GameProfile, 'name' | 'presetId' | 'overlay' | 'gammaPreset'>,
  boost: Pick<GameAdvancedConfig, 'tweaks' | 'backgroundApps'>,
  profile: ProfileSettings | null
): SharedSetup {
  const tweaks = [...new Set(boost.tweaks)]
  const filter = profile?.filter ?? null
  return {
    game: game.name,
    libraryId: game.presetId ?? null,
    preset: matchingPreset(tweaks),
    tweaks,
    backgroundApps: [...new Set(boost.backgroundApps.map((n) => n.toLowerCase()))],
    overlay: game.overlay,
    gamma: game.gammaPreset === 'custom' ? null : game.gammaPreset,
    resolution: profile?.resolution ? { width: profile.resolution.width, height: profile.resolution.height } : null,
    filter: filter === null || filter.kind === 'profile' ? null : filter
  }
}

/** What the share dialog and the import preview list, one line per part of the setup. */
export function setupLines(t: Translate, s: SharedSetup): { label: string; value: string }[] {
  const keep = t('profiles.ui.keep')
  return [
    { label: t('games.rows.preset'), value: s.preset ? t(`tune.preset.${s.preset}.title`) : s.tweaks.length ? t('tune.ui.customMix') : t('games.share.noBoost') },
    { label: t('games.share.tweaks'), value: s.tweaks.length ? s.tweaks.map((id) => t(`tune.tweak.${id}.title`)).join(', ') : t('games.none') },
    { label: t('games.share.backgroundApps'), value: s.backgroundApps.length ? s.backgroundApps.join(', ') : t('games.none') },
    { label: t('games.rows.overlay'), value: s.overlay ? t('games.share.on') : t('games.share.off') },
    { label: t('games.gammaWhilePlaying'), value: s.gamma ? t(`games.gamma.${s.gamma}`) : t('games.share.gammaCustom') },
    { label: t('profiles.kind.resolution'), value: s.resolution ? `${s.resolution.width} x ${s.resolution.height}` : keep },
    { label: t('profiles.kind.filter'), value: s.filter === null ? keep : s.filter.kind === 'off' ? t('profiles.value.filterOff') : t(`screen.look.${s.filter.look}.name`) }
  ]
}
