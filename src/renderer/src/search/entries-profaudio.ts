/** profaudio: the sound choices of "When I play this game" (Games page, a game's options). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'games.profile.output', page: 'games', anchor: 'games.profile.output', title: 'profiles.search.output', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'profiles.search.outputKw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.profile.voice', page: 'games', anchor: 'games.profile.voice', title: 'profiles.search.voice', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'profiles.search.voiceKw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.profile.volumes', page: 'games', anchor: 'games.profile.volumes', title: 'profiles.search.volumes', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'profiles.search.volumesKw', min: 'advanced', tab: 'options' }
])
