/** Play from Vizor (the Play button in the hero of a game's page on the Games page) in the search. */
import { registerSearch } from './registry'

// planc step 3: `tab: 'options'` opens a game's page (pages/games-logic.ts GAME_PAGE), where the anchor is
registerSearch([{ kind: 'setting', id: 'games.play', page: 'games', anchor: 'games.play', title: 'launch.search.title', crumbs: ['games.title'], keywords: 'launch.search.kw', min: 'basic', tab: 'options' }])
