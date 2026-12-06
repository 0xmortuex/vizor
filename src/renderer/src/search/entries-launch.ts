/** Play from Vizor (the Play button in each game's row on the Games page) in the search. */
import { registerSearch } from './registry'

registerSearch([{ kind: 'setting', id: 'games.play', page: 'games', anchor: 'games.play', title: 'launch.search.title', crumbs: ['games.title'], keywords: 'launch.search.kw', min: 'basic' }])
