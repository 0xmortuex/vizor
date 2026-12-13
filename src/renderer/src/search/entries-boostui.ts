/** boostui: the engine-start button and "Auto boost when a game opens" at the top of the Game boost page. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'boostui.engine', page: 'boost', anchor: 'boostui.engine', title: 'boostui.search.engine', crumbs: [], keywords: 'boostui.search.engineKw', min: 'basic' },
  { kind: 'setting', id: 'boostui.auto', page: 'boost', anchor: 'boostui.auto', title: 'boostui.search.auto', crumbs: [], keywords: 'boostui.search.autoKw', min: 'basic' },
  { kind: 'setting', id: 'boostui.autoGame', page: 'boost', anchor: 'boostui.auto', title: 'boostui.search.autoGame', crumbs: ['boostui.search.auto'], keywords: 'boostui.search.autoKw', min: 'basic' }
])
