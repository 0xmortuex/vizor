/** latbadge: the latency badges of the in-game overlay (the switch at every level, the card in Advanced). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'latbadge.switch', page: 'overlay', anchor: 'latbadge.switch', title: 'latbadge.search.title', crumbs: ['overlay.page.whatShows'], keywords: 'latbadge.search.kw', min: 'basic' },
  { kind: 'setting', id: 'latbadge.card', page: 'overlay', anchor: 'latbadge.card', title: 'latbadge.card.title', crumbs: [], keywords: 'latbadge.search.kw', min: 'advanced' },
])
