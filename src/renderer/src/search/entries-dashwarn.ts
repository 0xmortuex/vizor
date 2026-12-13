/** dashwarn: the readiness card's "Got it" (Dashboard) and the bypass auto start for Roblox / Discord (Bypass page). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'dashwarn.ready', page: 'dashboard', title: 'dashwarn.search.readyTitle', crumbs: [], keywords: 'dashwarn.search.readyKw', min: 'basic' },
  { kind: 'setting', id: 'dashwarn.auto', page: 'bypass', anchor: 'dashwarn.auto', title: 'dashwarn.search.autoTitle', crumbs: [], keywords: 'dashwarn.search.autoKw', min: 'basic' },
  { kind: 'setting', id: 'dashwarn.auto.roblox', page: 'bypass', anchor: 'dashwarn.auto.roblox', title: 'dashwarn.auto.roblox.title', crumbs: ['dashwarn.auto.title'], keywords: 'dashwarn.search.robloxKw', min: 'basic' },
  { kind: 'setting', id: 'dashwarn.auto.discord', page: 'bypass', anchor: 'dashwarn.auto.discord', title: 'dashwarn.auto.discord.title', crumbs: ['dashwarn.auto.title'], keywords: 'dashwarn.search.discordKw', min: 'basic' }
])
