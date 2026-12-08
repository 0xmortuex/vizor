/** drift: the "Tweaks Windows undid" card in Doctor and its "When Windows undoes a tweak" choice. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'drift.card', page: 'doctor', anchor: 'drift.card', title: 'drift.search.title', crumbs: [], keywords: 'drift.search.kw', min: 'basic' },
  { kind: 'setting', id: 'drift.mode', page: 'doctor', anchor: 'drift.mode', title: 'drift.search.modeTitle', crumbs: ['drift.search.title'], keywords: 'drift.search.modeKw', min: 'basic' }
])
