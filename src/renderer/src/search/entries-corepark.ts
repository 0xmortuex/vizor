/** corepark: the CPU choice of a game profile (Basic) and its values per side (Advanced) in the search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'games.profile.cpu', page: 'games', anchor: 'games.profile.cpu', title: 'corepark.search.title', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'corepark.kw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.profile.cpuValues', page: 'games', anchor: 'games.profile.cpuValues', title: 'corepark.ui.advTitle', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'corepark.kw', min: 'advanced', tab: 'options' }
])
