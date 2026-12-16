/**
 * Data schemas. Everything stored on disk and everything that crosses the
 * IPC boundary is described here once; TypeScript types are inferred from it.
 * The renderer imports these with `import type` only, so zod never ships there.
 */
import { z } from 'zod'
import { LIVE_BAR_MODES } from './livebar' // planc: the live bar
import { crosshairSettingsSchema, gameCrosshairSchema, userCrosshairSchema } from './crosshair-schema'
import { LANGUAGES } from './i18n/types'
import { THEME_CONTRASTS, THEME_IDS, UI_FONT_IDS, UI_SIZE_IDS, UI_STYLES } from './themes'
import { SNOW_SETTINGS } from './snow' // pivotlook
import { OVERLAY_COLOR_MODES } from './overlay-look' // ovtheme
import { UI_LEVELS } from './levels'
import { NAV_LAYOUTS } from './nav'
import { noticePrefsSchema } from './notice-prefs' // notifprefs
import { neverTouchListSchema } from './never-touch' // nevertouch
import { autoBoostSettingsSchema } from './autoboost' // boostui
import { savesSettingsSchema } from './saves' // saves
import { stayChoiceSchema } from './stayingame' // stayingame

export * from './crosshair-schema'

export const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'id: lowercase letters, digits and dashes')

/** A bare Windows executable file name such as "RobloxPlayerBeta.exe". */
export const exeNameSchema = z
  .string()
  .max(128)
  .regex(/^[^\\/:*?"<>|\r\n]+\.exe$/i, 'must be an .exe file name without a folder')

const hostnameRe = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i
export const hostSchema = z.string().regex(hostnameRe, 'must be a host name or IPv4 address')

export const ipv4Schema = z.ipv4()

/** Electron accelerator limited to modifier(s) + one key. */
export const acceleratorSchema = z
  .string()
  .regex(
    /^((CommandOrControl|Control|Ctrl|Alt|Shift|Super)\+){1,3}([A-Z0-9]|F([1-9]|1[0-2]))$/,
    'use e.g. CommandOrControl+Shift+O'
  )

export const bypassProfileSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(60),
  /** winws arguments, one per entry, e.g. "--dpi-desync=fake,split2". */
  args: z.array(z.string().min(2).max(300)).min(1).max(60),
  builtIn: z.boolean()
})
export type BypassProfile = z.infer<typeof bypassProfileSchema>

export const gammaSettingsSchema = z.object({
  /** Exponent applied as x^(1/gamma). 1 = unchanged, >1 brightens shadows. */
  gamma: z.number().min(0.5).max(2.5),
  /** Added after the curve, -0.3 .. 0.3 of full scale. */
  brightness: z.number().min(-0.3).max(0.3),
  /** Stretch around mid grey. 1 = unchanged. */
  contrast: z.number().min(0.5).max(1.5)
})
export type GammaSettings = z.infer<typeof gammaSettingsSchema>

export const gammaPresetIdSchema = z.enum(['off', 'light', 'strong', 'custom'])
export type GammaPresetId = z.infer<typeof gammaPresetIdSchema>

export const powerPlanChoiceSchema = z.enum(['none', 'high', 'ultimate'])
export type PowerPlanChoice = z.infer<typeof powerPlanChoiceSchema>

export const boostConfigSchema = z.object({
  enabled: z.boolean(),
  /** Apply without asking when the game starts (only after the owner reviewed the preview). */
  auto: z.boolean(),
  closeApps: z.array(exeNameSchema).max(40),
  suspendApps: z.array(exeNameSchema).max(40),
  raisePriority: z.boolean(),
  powerPlan: powerPlanChoiceSchema,
  relaunchClosed: z.boolean()
})
export type BoostConfig = z.infer<typeof boostConfigSchema>

export const gameProfileSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(60),
  exe: exeNameSchema,
  bypassProfileId: idSchema.nullable(),
  boost: boostConfigSchema,
  gammaPreset: gammaPresetIdSchema,
  overlay: z.boolean(),
  /** Library preset this profile was made from (null/absent: made by hand). Lets "Reset to preset" find its suggestions. */
  presetId: idSchema.nullable().optional(),
  /** Crosshair overlay choice for this game (absent: none). `show` is only ever on because the owner turned it on. */
  crosshair: gameCrosshairSchema.nullable().optional(),
  // acgate: begin
  /** What the anti-cheat gate does before this game starts (absent: "warn"; older files have none). */
  antiCheatGate: z.enum(['warn', 'block', 'off']).optional(),
  /** Stop the bypass when this game starts (absent: no). The bypass's own stop path is used. */
  stopBypassBeforeGame: z.boolean().optional(),
  // acgate: end
  /** "While this game is in front" (absent: every switch off). */
  stayInGame: stayChoiceSchema.optional() // stayingame
})
export type GameProfile = z.infer<typeof gameProfileSchema>

export const overlayPositionSchema = z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
export type OverlayPosition = z.infer<typeof overlayPositionSchema>

export const pingTargetSchema = z.object({
  id: idSchema,
  label: z.string().min(1).max(40),
  host: hostSchema
})
export type PingTarget = z.infer<typeof pingTargetSchema>

export const settingsSchema = z.object({
  /**
   * Colour theme: 'dark' and 'light' (the only values before the Vizor themes, so older files load as they
   * are) or one of Vizor's themes (src/shared/themes.ts).
   */
  theme: z.enum(THEME_IDS),
  /** Interface font (src/shared/themes.ts UI_FONTS). Absent: the app's own Segoe UI Variable stack. */
  uiFont: z.enum(UI_FONT_IDS).optional(),
  /** Interface size (zoom of the main window). Absent: normal. */
  uiSize: z.enum(UI_SIZE_IDS).optional(),
  /** 'soft' rounded or 'hud' cut corners. Absent: soft, the look before the option existed. */
  uiStyle: z.enum(UI_STYLES).optional(),
  /**
   * Internal, not in Settings yet: how dark Vizor themes reach 4.5:1 text contrast (src/shared/themes.ts
   * THEME_CONTRASTS). Absent: 'dark-cards' (the owner's pick, 2026-12-06).
   */
  themeContrast: z.enum(THEME_CONTRASTS).optional(),
  /** pivotlook: snow in the main window (src/shared/snow.ts). Absent: 'auto', light snow with a winter theme only. */
  snow: z.enum(SNOW_SETTINGS).optional(),
  /**
   * The older Simple / Advanced mode, replaced by `uiLevel`. Still read so older files load: 'simple' means
   * Basic, 'advanced' Advanced; absent (and no `uiLevel`) means Advanced (src/shared/levels.ts). No longer written.
   */
  uiMode: z.enum(['simple', 'advanced']).optional(),
  /** The detail level: Basic or Advanced (src/shared/levels.ts). A new install is created with 'basic'. */
  uiLevel: z.enum(UI_LEVELS).optional(),
  /** Debug details (raw numbers, logs, PIDs). Only shown while `uiLevel` is Advanced. Absent: off. */
  uiDebug: z.boolean().optional(),
  /** The navigation layout: 'grouped' sidebar (absent, the default) or 'rail' (icon rail + section panel). */
  navLayout: z.enum(NAV_LAYOUTS).optional(),
  /** The live bar above every page (src/shared/livebar.ts): 'full' (absent), 'compact' or 'hidden'. */
  liveBar: z.enum(LIVE_BAR_MODES).optional(),
  /**
   * The starred sidebar pages of the older Advanced mode. No longer used (the sidebar is grouped now); still
   * read so files that have it load.
   */
  navFavourites: z.array(z.string().min(1).max(40)).max(40).optional(),
  /**
   * The language of the interface. Absent in a file written before languages existed: the Windows display
   * language decides at each start (Turkish -> 'tr', anything else -> 'en'; src/shared/i18n). A new install
   * is created with the language that rule picks (src/main/store.ts).
   */
  language: z.enum(LANGUAGES).optional(),
  startMinimized: z.boolean(),
  /** notifprefs: which Windows notifications are shown (src/shared/notice-prefs.ts). Absent: all of them. */
  notices: noticePrefsSchema.optional(), // notifprefs
  /** dnd: "Quiet while I play": Vizor's own notifications are held while a game runs (src/main/quiet-play.ts). Absent: off. */
  quietPlay: z.boolean().optional(), // dnd
  zapretDir: z.string().min(3).max(260),
  overlay: z.object({
    hotkey: acceleratorSchema,
    position: overlayPositionSchema,
    opacity: z.number().min(0.3).max(1),
    showFps: z.boolean(),
    showPing: z.boolean(),
    showCpu: z.boolean(),
    showGpu: z.boolean(),
    showClock: z.boolean(),
    /** ovtheme: the card's colours, 'theme' (absent, the default) or the fixed 'classic' look (src/shared/overlay-look.ts). */
    colors: z.enum(OVERLAY_COLOR_MODES).optional(),
    /** latbadge: the latency badges (present mode). Absent: on in Advanced and Debug, off in Basic (src/shared/present-mode.ts). */
    showLatencyBadges: z.boolean().optional(), // latbadge
    /** bound: the CPU-/GPU-limited badge. Absent: on in Advanced and Debug, off in Basic (src/shared/bound.ts). */
    showBoundBadge: z.boolean().optional(), // bound
  }),
  gamma: z.object({
    hotkey: acceleratorSchema,
    /** Preset the hotkey toggles. */
    hotkeyPreset: gammaPresetIdSchema.exclude(['off']),
    custom: gammaSettingsSchema
  }),
  pingTargets: z.array(pingTargetSchema).min(1).max(8),
  crosshair: crosshairSettingsSchema,
  /** nevertouch: programs Optimize never suggests and the boost never closes or pauses (src/shared/never-touch.ts). Absent: none. */
  neverTouch: neverTouchListSchema.optional(),
  /** boostui: "Auto boost when a game opens" for every game, with per-game opt-outs (src/shared/autoboost.ts). Absent: off. */
  autoBoost: autoBoostSettingsSchema.optional(), // boostui
  /** saves: back up game saves after each session (src/shared/saves.ts). Absent: off. */
  saves: savesSettingsSchema.optional(), // saves
})
export type Settings = z.infer<typeof settingsSchema>

/** Game library state kept on this PC. Presets themselves ship with the app and are not stored here. */
export const librarySchema = z.object({
  /** Program name the owner confirmed for a preset (picked from its install folder or from running programs). */
  confirmedExes: z.record(idSchema, exeNameSchema),
  /** Folder the confirmed program lives in. A weak (shared or generic) program name is only matched inside it. */
  confirmedDirs: z.record(idSchema, z.string().min(3).max(260)).optional()
})
export type LibraryState = z.infer<typeof librarySchema>

/** Settings as they were before the crosshair section (data versions 1 and 2). */
export const settingsV2Schema = settingsSchema.omit({ crosshair: true })

/** Version 1: before the game library. Kept so old files can be migrated (see src/main/data-migration.ts). */
export const appDataV1Schema = z.object({
  version: z.literal(1),
  settings: settingsV2Schema,
  bypassProfiles: z.array(bypassProfileSchema).max(30),
  games: z.array(gameProfileSchema).max(50)
})
export type AppDataV1 = z.infer<typeof appDataV1Schema>

/** Version 2: the game library, before the crosshair section. */
export const appDataV2Schema = z.object({
  version: z.literal(2),
  settings: settingsV2Schema,
  bypassProfiles: z.array(bypassProfileSchema).max(30),
  games: z.array(gameProfileSchema).max(50),
  library: librarySchema
})
export type AppDataV2 = z.infer<typeof appDataV2Schema>

export const APP_DATA_VERSION = 4

const appDataFields = {
  settings: settingsSchema,
  bypassProfiles: z.array(bypassProfileSchema).max(30),
  games: z.array(gameProfileSchema).max(50),
  library: librarySchema,
  /** The owner's saved crosshairs (the stock ones ship with the app). */
  crosshairs: z.array(userCrosshairSchema).max(100)
}

function uniqueCrosshairIds(d: { crosshairs: { id: string }[] }, ctx: z.RefinementCtx): void {
  const seen = new Set<string>()
  d.crosshairs.forEach((c, i) => {
    if (seen.has(c.id)) ctx.addIssue({ code: 'custom', path: ['crosshairs', i, 'id'], message: `crosshair id "${c.id}" is used twice` })
    seen.add(c.id)
  })
}

/** Version 3: the same shape, before the built-in Discord bypass profile was folded into the default one. */
export const appDataV3Schema = z.object({ version: z.literal(3), ...appDataFields }).superRefine(uniqueCrosshairIds)
export type AppDataV3 = z.infer<typeof appDataV3Schema>

export const appDataSchema = z.object({ version: z.literal(APP_DATA_VERSION), ...appDataFields }).superRefine(uniqueCrosshairIds)
export type AppData = z.infer<typeof appDataSchema>

/** What the owner ticked in a library game's detail view (see src/shared/library.ts). */
export const presetSelectionSchema = z
  .object({
    presetId: idSchema,
    exe: exeNameSchema,
    name: z.string().min(1).max(60),
    bypassProfileId: idSchema.nullable(),
    closeApps: z.array(exeNameSchema).max(40),
    suspendApps: z.array(exeNameSchema).max(40),
    raisePriority: z.boolean(),
    powerPlan: powerPlanChoiceSchema,
    gammaPreset: z.enum(['off', 'light', 'strong']),
    overlay: z.boolean()
  })
  .strict()

/** Partial settings update sent from the Settings page. */
export const settingsPatchSchema = settingsSchema.partial()
export type SettingsPatch = z.infer<typeof settingsPatchSchema>
