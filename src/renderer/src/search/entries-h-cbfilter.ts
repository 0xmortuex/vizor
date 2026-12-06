/** cbfilter: the Screen page's colour-vision presets (pages/ScreenVision.tsx) in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'cbfilter.screen.vision', page: 'screen', tab: 'picture', anchor: 'cbfilter.screen.vision', title: 'screen.vision.title', crumbs: [], keywords: 'screen.vision.kw', min: 'basic' },
  { kind: 'setting', id: 'cbfilter.screen.vision.hotkey', page: 'screen', tab: 'picture', anchor: 'cbfilter.screen.vision.hotkey', title: 'screen.vision.hotkey', crumbs: ['screen.vision.title'], keywords: 'screen.vision.kw', min: 'advanced' }
])
