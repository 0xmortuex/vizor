/** dlpause: "Pause downloads while I play" on the Network page (Basic and the Ping tab in Advanced). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'dlpause.card', page: 'network', anchor: 'dlpause.card', title: 'dlpause.search.title', crumbs: [], keywords: 'dlpause.search.kw', min: 'basic', tab: 'ping' }
])
