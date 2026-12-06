/**
 * The crosshair library as one list: the built-in presets and the owner's saved crosshairs, by id.
 *
 * This is the read side of the API other features use to pick a crosshair (see
 * docs/CROSSHAIR-LIBRARY.md). The write side is `crosshair:save` / `crosshair:delete`, and the
 * crosshair is put on the screen by id with `crosshair:show` (CrosshairService.showPreset).
 *
 * No zod and no Electron here, so the renderer, the main process and the tests can all import it.
 */
import { crosshairName, findCrosshair, STOCK_CROSSHAIRS, STOCK_ID_PREFIX } from './crosshair-presets'
import type { CrosshairSpec, UserCrosshair } from './crosshair-schema'
import type { Translate } from './i18n'

export interface CrosshairLibraryEntry {
  /** Stable id: "stock-..." for a built-in preset, otherwise the saved crosshair's id. */
  id: string
  /** Display name, in the current language for a built-in preset. */
  name: string
  /** True for a built-in preset (cannot be renamed or deleted). */
  stock: boolean
  spec: CrosshairSpec
}

/** Saved crosshairs first (in the order the owner made them), then the built-in presets. */
export function listCrosshairs(saved: readonly UserCrosshair[], t: Translate): CrosshairLibraryEntry[] {
  return [
    ...saved.map((c) => ({ id: c.id, name: c.name, stock: false, spec: c.spec })),
    ...STOCK_CROSSHAIRS.map((c) => ({ id: c.id, name: crosshairName(c, t), stock: true, spec: c.spec }))
  ]
}

/** One entry by id. Raises when no crosshair has that id (it was deleted, or the id is wrong). */
export function getCrosshair(saved: readonly UserCrosshair[], id: string, t: Translate): CrosshairLibraryEntry {
  const c = findCrosshair(saved, id)
  if (!c) throw new Error(t('crosshair.err.gone', { id }))
  return { id: c.id, name: crosshairName(c, t), stock: c.id.startsWith(STOCK_ID_PREFIX), spec: c.spec }
}
