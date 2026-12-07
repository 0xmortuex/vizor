/** adshide: "Hide while aiming" on the Crosshair page. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'adshide.enable', page: 'crosshair', anchor: 'adshide.enable', title: 'adshide.search.title', crumbs: ['adshide.card.title'], keywords: 'adshide.search.kw', min: 'basic' },
  { kind: 'setting', id: 'adshide.mode', page: 'crosshair', anchor: 'adshide.mode', title: 'adshide.card.mode', crumbs: ['adshide.card.title'], keywords: 'adshide.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'adshide.delay', page: 'crosshair', anchor: 'adshide.delay', title: 'adshide.card.delay', crumbs: ['adshide.card.title'], keywords: 'adshide.search.kw', min: 'advanced' },
])
