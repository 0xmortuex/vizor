/** Argument validation for the screen:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { CUSTOM_TIMINGS, resolutionSizeSchema } from '../../shared/screen'
import { filterModeSchema, filterParamsPatchSchema, profileNameSchema } from '../../shared/screen-color'
import type { InvokeMap, ScreenChannel } from '../../shared/ipc'
import { VISION_PRESETS } from '../../shared/screen-vision' // cbfilter

const none = z.tuple([])
const size = z.tuple([resolutionSizeSchema])

export const screenIpcArgSchemas: { [C in ScreenChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'screen:get': none,
  'screen:resApply': size,
  'screen:resBack': none,
  'screen:resCustom': z.tuple([resolutionSizeSchema, z.number().int().min(24).max(1000), z.enum(CUSTOM_TIMINGS)]),
  'screen:resCustomDismiss': none,
  'screen:resAdd': z.tuple([z.object({ width: z.number().int().min(1).max(100000), height: z.number().int().min(1).max(100000) }).strict()]),
  'screen:resRemove': size,
  'screen:resFavourite': z.tuple([resolutionSizeSchema, z.boolean()]),
  'screen:resetBroken': none,
  'screen:colorGet': none,
  'screen:eyeSet': z.tuple([z.object({ on: z.boolean().optional(), level: z.number().int().min(0).max(100).optional() }).strict()]),
  'screen:filterSet': z.tuple([z.boolean()]),
  'screen:filterMode': z.tuple([filterModeSchema]),
  'screen:filterParams': z.tuple([filterParamsPatchSchema]),
  'screen:filterReset': none,
  'screen:filterLook': z.tuple([z.enum(['normal', 'vivid', 'dark', 'sharp', 'cine'])]),
  'screen:profileSave': z.tuple([z.string().max(60)]),
  'screen:profileLoad': z.tuple([profileNameSchema]),
  'screen:profileDelete': z.tuple([profileNameSchema]),
  'screen:filterPreview': z.tuple([z.number().int().min(0).max(2), z.number().int().min(8).max(1024), z.number().int().min(8).max(1024)]),
  'screen:lookThumbs': z.tuple([z.number().int().min(8).max(1024), z.number().int().min(8).max(1024)]),
  'screen:filterHotkey': z.tuple([z.string().min(1).max(60).nullable()]),
  'screen:enginePath': z.tuple([z.string().min(1).max(1000).nullable()]),
  'screen:colorResetBroken': none,
  'screen:visionSet': z.tuple([z.object({ on: z.boolean().optional(), preset: z.enum(VISION_PRESETS).optional() }).strict()]), // cbfilter
  'screen:visionHotkey': z.tuple([z.string().min(1).max(60).nullable()]), // cbfilter
}
