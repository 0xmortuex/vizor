/**
 * The quick panel's two ports onto the app: what the tiles read and which existing call each tile makes.
 * Each QpAction goes to exactly the path the app already uses for it (no new logic):
 *   boost-apply / boost-restore  controller.applyBoost / restoreBoostNow (as the voice command "boost on/off")
 *   quick crosshair / mic        QuickService.run (the Dashboard strip's validated path)
 *   crosshair-show               CrosshairService.showPreset (the Crosshair page's "Show")
 *   voicefx / voicefx-preset     VoiceFxService.start / stop / setPreset (the Voice changer tab)
 *   eye / vision / filter        ScreenColorService.setEye / setVision / setFilterOn (the Screen page)
 */
import type { QpAction, QpInput } from '../../shared/quickpanel'
import type { QuickActionView } from '../../shared/quick-actions'
import type { AppStatus } from '../../shared/types'
import type { ScreenColorState } from '../../shared/screen-color'
import type { VoiceFxSnapshot } from '../../shared/voicefx'
import { effectsOf, type VoiceFxPresetId } from '../../shared/voicefx-effects'
import { t } from '../i18n'

export interface QpWireDeps {
  status: () => AppStatus
  quickViews: () => QuickActionView[]
  quickRun: (id: 'crosshair' | 'mic') => Promise<void>
  savedCrosshairs: () => { id: string; name: string }[]
  crosshairShownId: () => string | null
  showCrosshair: (id: string) => void
  applyBoost: (gameId: string) => Promise<void>
  restoreBoost: () => Promise<{ errors: string[] }>
  voicefx: () => VoiceFxSnapshot
  voicefxStart: () => Promise<unknown>
  voicefxStop: () => Promise<unknown>
  voicefxPreset: (id: VoiceFxPresetId) => Promise<unknown>
  color: () => ScreenColorState
  setEye: (on: boolean) => Promise<unknown>
  setVision: (on: boolean) => Promise<unknown>
  setFilter: (on: boolean) => Promise<unknown>
}

export function readQpInput(d: QpWireDeps): QpInput {
  const status = d.status()
  const v = d.voicefx()
  const c = d.color()
  return {
    status: { safeMode: status.safeMode, boost: status.boost, runningGames: status.runningGames, crosshair: status.crosshair },
    quick: d.quickViews(),
    crosshairs: d.savedCrosshairs(),
    crosshairShownId: d.crosshairShownId(),
    voicefx: { running: v.running, phase: v.phase, effects: effectsOf(v.file), error: v.error },
    color: { eyeOn: c.file.eye.on, visionOn: c.file.vision.on, visionPreset: c.file.vision.preset, filterOn: c.filterOn, matrixProblem: c.matrixProblem }
  }
}

export async function executeQpAction(d: QpWireDeps, a: QpAction): Promise<void> {
  switch (a.kind) {
    case 'boost-apply':
      await d.applyBoost(a.gameId)
      return
    case 'boost-restore': {
      const r = await d.restoreBoost()
      if (r.errors.length > 0) throw new Error(t('quickpanel.err.restore', { errors: r.errors.join('; ') }))
      return
    }
    case 'quick':
      await d.quickRun(a.id)
      return
    case 'crosshair-show':
      d.showCrosshair(a.id)
      return
    case 'voicefx':
      await (a.on ? d.voicefxStart() : d.voicefxStop())
      return
    case 'voicefx-preset':
      await d.voicefxPreset(a.id)
      return
    case 'eye':
      await d.setEye(a.on)
      return
    case 'vision':
      await d.setVision(a.on)
      return
    case 'filter':
      await d.setFilter(a.on)
      return
  }
}
