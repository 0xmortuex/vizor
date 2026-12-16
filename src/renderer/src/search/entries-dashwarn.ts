/** dashwarn: the readiness card's "Got it" (Dashboard) and the bypass auto start for Roblox / Discord (Bypass page). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'dashwarn.ready', page: 'dashboard', title: 'dashwarn.search.readyTitle', crumbs: [], keywords: 'dashwarn.search.readyKw', min: 'basic' },
  { kind: 'setting', id: 'dashwarn.auto', page: 'bypass', anchor: 'dashwarn.auto', title: 'dashwarn.search.autoTitle', crumbs: [], keywords: 'dashwarn.search.autoKw', min: 'basic' },
  { kind: 'setting', id: 'dashwarn.auto.both', page: 'bypass', anchor: 'dashwarn.auto.both', title: 'dashwarn.auto.both.title', crumbs: ['dashwarn.auto.title'], keywords: 'dashwarn.search.bothKw', min: 'basic' }
])
