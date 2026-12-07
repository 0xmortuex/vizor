/** ptt: push-to-talk on the Audio page, Microphone tab (the switch, key and mode in Basic; delay, device and sound in Advanced). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'ptt.card', page: 'audio', audioTab: 'microphone', anchor: 'ptt.card', title: 'ptt.search.title', crumbs: [], keywords: 'ptt.search.kw', min: 'basic' },
  { kind: 'setting', id: 'ptt.key', page: 'audio', audioTab: 'microphone', anchor: 'ptt.key', title: 'ptt.search.key', crumbs: ['ptt.card.title'], keywords: 'ptt.search.kw', min: 'basic' },
  { kind: 'setting', id: 'ptt.mode', page: 'audio', audioTab: 'microphone', anchor: 'ptt.mode', title: 'ptt.search.mode', crumbs: ['ptt.card.title'], keywords: 'ptt.search.kw', min: 'basic' },
  { kind: 'setting', id: 'ptt.delay', page: 'audio', audioTab: 'microphone', anchor: 'ptt.delay', title: 'ptt.search.delay', crumbs: ['ptt.card.title'], keywords: 'ptt.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'ptt.device', page: 'audio', audioTab: 'microphone', anchor: 'ptt.device', title: 'ptt.search.device', crumbs: ['ptt.card.title'], keywords: 'ptt.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'ptt.cue', page: 'audio', audioTab: 'microphone', anchor: 'ptt.cue', title: 'ptt.search.cue', crumbs: ['ptt.card.title'], keywords: 'ptt.search.kw', min: 'advanced' }
])
