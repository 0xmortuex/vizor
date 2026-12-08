/** bound: the CPU-/GPU-limited badge of the overlay (the switch at every level, the card in Advanced) and the recap's limit timeline and stutter score. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'bound.switch', page: 'overlay', anchor: 'bound.switch', title: 'bound.search.badge', crumbs: ['overlay.page.whatShows'], keywords: 'bound.search.kw', min: 'basic' },
  { kind: 'setting', id: 'bound.card', page: 'overlay', anchor: 'bound.card', title: 'bound.search.card', crumbs: [], keywords: 'bound.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'bound.recap', page: 'dashboard', anchor: 'recap.card', title: 'bound.search.recap', crumbs: [], keywords: 'bound.search.kw', min: 'basic' },
])
