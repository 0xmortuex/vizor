/** nvprofile: NVIDIA driver settings in a game's options on the Games page. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'games.nvprofile', page: 'games', anchor: 'games.nvprofile', title: 'nvprofile.search.title', crumbs: ['games.title'], keywords: 'nvprofile.search.kw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.nvprofile.lowLatency', page: 'games', anchor: 'games.nvprofile.lowLatency', title: 'nvprofile.group.lowLatency.title', crumbs: ['games.title', 'nvprofile.ui.title'], keywords: 'nvprofile.search.lowLatencyKw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.nvprofile.fpsCap', page: 'games', anchor: 'games.nvprofile.fpsCap', title: 'nvprofile.group.fpsCap.title', crumbs: ['games.title', 'nvprofile.ui.title'], keywords: 'nvprofile.search.fpsCapKw', min: 'basic', tab: 'options' },
  { kind: 'setting', id: 'games.nvprofile.rbar', page: 'games', anchor: 'games.nvprofile.rbar', title: 'nvprofile.ui.rbarTitle', crumbs: ['games.title', 'nvprofile.ui.title'], keywords: 'nvprofile.search.rbarKw', min: 'advanced', tab: 'options' },
  { kind: 'setting', id: 'games.nvprofile.debug', page: 'games', anchor: 'games.nvprofile.debug', title: 'nvprofile.ui.debugTitle', crumbs: ['games.title', 'nvprofile.ui.title'], keywords: 'nvprofile.search.debugKw', min: 'debug', tab: 'options' },
])
