/** Voice changer presets (Audio page, Voice changer tab): the preset tiles, the effect sliders and the Debug view. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.vfxPresets', page: 'audio', audioTab: 'voicefx', anchor: 'audio.vfx.presets', title: 'audio.vfx.preset.title', crumbs: ['audio.vfx.changer.title'], keywords: 'audio.kw.vfxPresets', min: 'basic' },
  { kind: 'setting', id: 'audio.vfxEffects', page: 'audio', audioTab: 'voicefx', anchor: 'p.sound.audio.voicefx.audio.vfx.fx.title', title: 'audio.vfx.fx.searchTitle', crumbs: ['audio.vfx.fx.title'], keywords: 'audio.kw.vfxEffects', min: 'advanced' },
  { kind: 'setting', id: 'audio.vfxDebug', page: 'audio', audioTab: 'voicefx', anchor: 'audio.vfx.debug', title: 'audio.vfx.debug.title', crumbs: ['audio.vfx.changer.title'], keywords: 'audio.kw.vfxDebug', min: 'debug' }
])
