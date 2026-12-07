/** cpulimit: "Keep background apps light while playing" on the Boost page (Basic switch, Advanced list). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'cpulimit.card', page: 'boost', anchor: 'cpulimit.card', title: 'cpulimit.search.title', crumbs: [], keywords: 'cpulimit.search.kw', min: 'basic' },
  { kind: 'setting', id: 'cpulimit.apps', page: 'boost', anchor: 'cpulimit.apps', title: 'cpulimit.search.apps', crumbs: [], keywords: 'cpulimit.search.kw', min: 'advanced' }
])
