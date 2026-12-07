/** noise: noise suppression on the Audio page's Voice changer tab (the switch, and its strength in Advanced). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.vfxNoise', page: 'audio', audioTab: 'voicefx', anchor: 'audio.vfx.noise', title: 'audio.vfx.noise.title', crumbs: ['audio.vfx.changer.title'], keywords: 'audio.kw.vfxNoise', min: 'basic' },
  { kind: 'setting', id: 'audio.vfxNoiseStrength', page: 'audio', audioTab: 'voicefx', anchor: 'audio.vfx.noiseStrength', title: 'audio.vfx.noise.searchStrength', crumbs: ['audio.vfx.changer.title', 'audio.vfx.noise.title'], keywords: 'audio.kw.vfxNoise', min: 'advanced' }
])
