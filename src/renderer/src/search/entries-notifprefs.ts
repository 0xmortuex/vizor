/** notifprefs: Settings > Notifications (which Windows notifications Vizor shows). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'notifprefs.card', page: 'settings', anchor: 'notifprefs.card', title: 'notifprefs.search.title', crumbs: [], keywords: 'notifprefs.search.kw', min: 'basic' }
])
