/** dpcdoc: the stutter driver finder (Doctor) and the crackle doctor (Audio › App volumes) in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'dpcdoc.stutter', page: 'doctor', anchor: 'dpcdoc.stutter', title: 'dpcdoc.search.stutter', crumbs: [], keywords: 'dpcdoc.search.stutterKw', min: 'basic' },
  { kind: 'setting', id: 'dpcdoc.audio', page: 'audio', audioTab: 'crackle', anchor: 'dpcdoc.audio', title: 'dpcdoc.search.audio', crumbs: ['audio.tab.mixer'], keywords: 'dpcdoc.search.audioKw', min: 'basic' }
])
