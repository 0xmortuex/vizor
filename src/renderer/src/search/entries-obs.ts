/** obs: Settings › OBS Studio and the OBS part of a game profile in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'obs.card', page: 'settings', anchor: 'obs.card', title: 'obs.search.card', crumbs: [], keywords: 'obs.search.kw', min: 'basic' },
  { kind: 'setting', id: 'obs.clip', page: 'settings', anchor: 'obs.clip', title: 'obs.search.clip', crumbs: ['obs.title'], keywords: 'obs.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'obs.overlay', page: 'settings', anchor: 'obs.overlay', title: 'obs.search.overlay', crumbs: ['obs.title'], keywords: 'obs.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'games.profile.obs', page: 'games', anchor: 'games.profile.obs', title: 'obs.search.profile', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'obs.search.kw', min: 'advanced', tab: 'options' }
])
