/** pivottools: the Pivot-inspired tools in the header search (stretched presets, eye protection key, VALORANT pause, This PC). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'pivottools.stretch', page: 'screen', tab: 'resolution', anchor: 'pivottools.stretch', title: 'pivottools.stretch.title', crumbs: ['screen.res.title'], keywords: 'pivottools.kw.stretch', min: 'basic' },
  { kind: 'setting', id: 'pivottools.eyeHotkey', page: 'screen', tab: 'picture', anchor: 'pivottools.eyeHotkey', title: 'pivottools.eye.title', crumbs: [], keywords: 'pivottools.kw.eyeHotkey', min: 'advanced' },
  { kind: 'setting', id: 'pivottools.valorant', page: 'settings', anchor: 'pivottools.valorant', title: 'pivottools.val.title', crumbs: [], keywords: 'pivottools.kw.valorant', min: 'basic' },
  { kind: 'setting', id: 'pivottools.hardware', page: 'doctor', anchor: 'pivottools.hardware', title: 'pivottools.hw.title', crumbs: [], keywords: 'pivottools.kw.hardware', min: 'basic' }
])
