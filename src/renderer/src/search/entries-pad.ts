/** The quick panel's game controller settings (Overlay page, in the quick panel's section). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'quickpanel.pad', page: 'overlay', anchor: 'quickpanel.pad', title: 'quickpanel.pad.use', crumbs: ['quickpanel.card.title'], keywords: 'quickpanel.pad.kw', min: 'basic' },
  { kind: 'setting', id: 'quickpanel.padChord', page: 'overlay', anchor: 'quickpanel.padChord', title: 'quickpanel.pad.chord', crumbs: ['quickpanel.card.title', 'quickpanel.pad.title'], keywords: 'quickpanel.pad.kw', min: 'basic' },
  { kind: 'setting', id: 'quickpanel.padStatus', page: 'overlay', anchor: 'quickpanel.padStatus', title: 'quickpanel.pad.status.connected', crumbs: ['quickpanel.card.title', 'quickpanel.pad.title'], keywords: 'quickpanel.pad.kw', min: 'advanced' },
  { kind: 'setting', id: 'quickpanel.padDebug', page: 'overlay', anchor: 'quickpanel.padDebug', title: 'quickpanel.pad.debug.title', crumbs: ['quickpanel.card.title'], keywords: 'quickpanel.pad.kw', min: 'debug' }
])
