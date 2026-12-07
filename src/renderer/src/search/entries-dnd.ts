/** dnd: "Quiet while I play" in Settings > Notifications. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'dnd.quiet', page: 'settings', anchor: 'dnd.quiet', title: 'dnd.search.title', crumbs: [], keywords: 'dnd.search.kw', min: 'basic' }
])
