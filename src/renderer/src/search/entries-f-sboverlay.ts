/** The soundboard overlay's settings (Audio page, Soundboard tab, under the board). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'sboverlay.toggle', page: 'audio', anchor: 'sboverlay.toggle', title: 'sboverlay.card.title', crumbs: [], keywords: 'sboverlay.kw.toggle', min: 'basic', audioTab: 'soundboard' },
  { kind: 'setting', id: 'sboverlay.key', page: 'audio', anchor: 'sboverlay.key', title: 'sboverlay.card.key', crumbs: ['sboverlay.card.title'], keywords: 'sboverlay.kw.toggle', min: 'basic', audioTab: 'soundboard' },
  { kind: 'setting', id: 'sboverlay.look', page: 'audio', anchor: 'sboverlay.look', title: 'sboverlay.look.title', crumbs: ['sboverlay.card.title'], keywords: 'sboverlay.kw.look', min: 'advanced', audioTab: 'soundboard' },
  { kind: 'setting', id: 'sboverlay.pads', page: 'audio', anchor: 'sboverlay.pads', title: 'sboverlay.pads.title', crumbs: ['sboverlay.card.title'], keywords: 'sboverlay.kw.pads', min: 'advanced', audioTab: 'soundboard' },
  { kind: 'setting', id: 'sboverlay.debug', page: 'audio', anchor: 'sboverlay.debug', title: 'sboverlay.debug.title', crumbs: ['sboverlay.card.title'], keywords: 'sboverlay.kw.debug', min: 'debug', audioTab: 'soundboard' }
])
