/** Game profiles ("When I play this game" inside a game's row on the Games page) in the search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'games.profile', page: 'games', anchor: 'games.profile', title: 'profiles.search.title', crumbs: ['games.title'], keywords: 'profiles.search.kw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.profile.resolution', page: 'games', anchor: 'games.profile.resolution', title: 'profiles.search.resolution', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'profiles.search.resolutionKw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.profile.log', page: 'games', anchor: 'games.profile.log', title: 'profiles.search.log', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'profiles.search.logKw', min: 'debug', tab: 'options' }
])
