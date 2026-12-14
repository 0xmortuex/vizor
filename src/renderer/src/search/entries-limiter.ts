/** limiter: the loudness limiter and the max volume cap on the Audio page's App volumes tab. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'limiter.card', page: 'audio', anchor: 'limiter.card', title: 'limiter.search.card', crumbs: [], keywords: 'limiter.search.kw', min: 'basic', audioTab: 'limiter' },
  { kind: 'setting', id: 'limiter.switch', page: 'audio', anchor: 'limiter.switch', title: 'limiter.search.switch', crumbs: ['limiter.search.card'], keywords: 'limiter.search.kw', min: 'basic', audioTab: 'limiter' },
  { kind: 'setting', id: 'limiter.strength', page: 'audio', anchor: 'limiter.strength', title: 'limiter.search.strength', crumbs: ['limiter.search.card'], keywords: 'limiter.search.kw', min: 'basic', audioTab: 'limiter' },
  { kind: 'setting', id: 'limiter.apps', page: 'audio', anchor: 'limiter.apps', title: 'limiter.search.apps', crumbs: ['limiter.search.card'], keywords: 'limiter.search.kw', min: 'advanced', audioTab: 'limiter' },
  { kind: 'setting', id: 'limiter.threshold', page: 'audio', anchor: 'limiter.threshold', title: 'limiter.search.threshold', crumbs: ['limiter.search.card'], keywords: 'limiter.search.kw', min: 'advanced', audioTab: 'limiter' },
  { kind: 'setting', id: 'limiter.release', page: 'audio', anchor: 'limiter.release', title: 'limiter.search.release', crumbs: ['limiter.search.card'], keywords: 'limiter.search.kw', min: 'advanced', audioTab: 'limiter' },
  { kind: 'setting', id: 'limiter.cap', page: 'audio', anchor: 'limiter.cap', title: 'limiter.search.cap', crumbs: ['limiter.search.card'], keywords: 'limiter.search.kwCap', min: 'advanced', audioTab: 'limiter' }
])
