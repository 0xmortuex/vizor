/** The screen:* IPC handlers. Thin: the validated arguments go straight to the services. */
import type { InvokeMap, ScreenChannel } from '../../shared/ipc'
import type { ResolutionService } from './resolution'
import type { ScreenColorService } from './color'
import type { ScreenState } from '../../shared/screen' // pivottools

export type ScreenHandlers = {
  [C in ScreenChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export interface ScreenHandlerDeps {
  resolution: ResolutionService
  color: ScreenColorService
  /** pivottools: runs a resolution change from the page under the keep-or-revert countdown. */
  guard?: { track(wanted: string, change: () => ScreenState): ScreenState }
}

export function createScreenHandlers(d: ScreenHandlerDeps): ScreenHandlers {
  const guarded = (wanted: string, change: () => ScreenState): ScreenState => (d.guard ? d.guard.track(wanted, change) : change()) // pivottools
  return {
    'screen:get': () => d.resolution.state(),
    'screen:resApply': (size) => guarded(`${size.width} x ${size.height}`, () => d.resolution.applyFromPage(size)), // pivottools: guarded
    'screen:resBack': () => guarded('the mode before', () => d.resolution.goBack()), // pivottools: guarded
    'screen:resCustom': (size, hz, timing) => guarded(`${size.width} x ${size.height} @ ${hz} Hz`, () => d.resolution.applyCustom(size, hz, timing)), // pivottools: guarded
    'screen:resCustomDismiss': () => d.resolution.dismissCustomProblem(),
    'screen:resAdd': (size) => d.resolution.add(size),
    'screen:resRemove': (size) => d.resolution.remove(size),
    'screen:resFavourite': (size, favourite) => d.resolution.setFavourite(size, favourite),
    'screen:resetBroken': () => d.resolution.resetBroken(),
    'screen:colorGet': () => d.color.state(),
    'screen:eyeSet': (patch) => d.color.setEye(patch),
    'screen:filterSet': (on) => d.color.setFilterOn(on),
    'screen:filterMode': (mode) => d.color.setMode(mode),
    'screen:filterParams': (patch) => d.color.setParams(patch),
    'screen:filterReset': () => d.color.reset(),
    'screen:filterLook': (key) => d.color.applyLook(key),
    'screen:profileSave': (name) => d.color.saveProfile(name),
    'screen:profileLoad': (name) => d.color.loadProfile(name),
    'screen:profileDelete': (name) => d.color.deleteProfile(name),
    'screen:filterPreview': (scene, width, height) => d.color.preview(scene, width, height),
    'screen:lookThumbs': (width, height) => d.color.lookThumbs(width, height),
    'screen:filterHotkey': (accel) => d.color.setHotkey(accel),
    'screen:enginePath': (p) => d.color.setEnginePath(p),
    'screen:colorResetBroken': () => d.color.resetBroken(),
    'screen:visionSet': (patch) => d.color.setVision(patch), // cbfilter
    'screen:visionHotkey': (accel) => d.color.setVisionHotkey(accel), // cbfilter
  }
}
