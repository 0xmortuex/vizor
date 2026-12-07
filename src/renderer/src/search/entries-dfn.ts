/** dfn: the noise suppressor on the Audio page's Voice changer tab (Standard or Strong (AI)), and Strong's limit in Advanced. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.vfxNoiseSuppressor', page: 'audio', audioTab: 'voicefx', anchor: 'audio.vfx.noiseSuppressor', title: 'audio.vfx.dfn.searchChoice', crumbs: ['audio.vfx.changer.title', 'audio.vfx.noise.title'], keywords: 'audio.kw.vfxDfn', min: 'basic' },
  { kind: 'setting', id: 'audio.vfxNoiseAttenLimit', page: 'audio', audioTab: 'voicefx', anchor: 'audio.vfx.noiseAttenLimit', title: 'audio.vfx.dfn.searchAtten', crumbs: ['audio.vfx.changer.title', 'audio.vfx.noise.title'], keywords: 'audio.kw.vfxDfn', min: 'advanced' }
])
