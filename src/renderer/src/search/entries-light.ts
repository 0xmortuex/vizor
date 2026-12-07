/** light: the Debug line in Settings with Vizor's own memory and CPU use. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'settings.selfUsage', page: 'settings', anchor: 'settings.selfUsage', title: 'settings.self.search', crumbs: [], keywords: 'settings.self.kw', min: 'debug' }
])
