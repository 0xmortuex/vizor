/** The quick panel's settings (Overlay page, under the overlay's own cards). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'quickpanel.toggle', page: 'overlay', anchor: 'quickpanel.toggle', title: 'quickpanel.card.title', crumbs: [], keywords: 'quickpanel.kw.toggle', min: 'basic' },
  { kind: 'setting', id: 'quickpanel.key', page: 'overlay', anchor: 'quickpanel.key', title: 'quickpanel.card.key', crumbs: ['quickpanel.card.title'], keywords: 'quickpanel.kw.toggle', min: 'basic' },
  { kind: 'setting', id: 'quickpanel.tiles', page: 'overlay', anchor: 'quickpanel.tiles', title: 'quickpanel.card.tilesTitle', crumbs: ['quickpanel.card.title'], keywords: 'quickpanel.kw.tiles', min: 'advanced' },
  { kind: 'setting', id: 'quickpanel.debug', page: 'overlay', anchor: 'quickpanel.debug', title: 'quickpanel.debug.title', crumbs: ['quickpanel.card.title'], keywords: 'quickpanel.kw.debug', min: 'debug' }
])
