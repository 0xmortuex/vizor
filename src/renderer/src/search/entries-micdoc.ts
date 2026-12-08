/** micdoc: a mic Windows will not open for apps. The Doctor card (finding, "Open this mic's sound settings", "Restart Windows audio"). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'micdoc.doctor', page: 'doctor', anchor: 'micdoc.doctor', title: 'micdoc.search.title', crumbs: [], keywords: 'micdoc.search.kw', min: 'basic' },
  {
    kind: 'feature',
    id: 'act.micdoc.openSettings',
    page: 'doctor',
    title: 'micdoc.search.openSettings',
    crumbs: [],
    keywords: 'micdoc.search.kw',
    min: 'basic',
    action: (c) => c.run(c.t('micdoc.ui.openSettings'), () => c.invoke('micdoc:openSettings'))
  }
])
