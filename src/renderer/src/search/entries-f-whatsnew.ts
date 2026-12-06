/** Search entries of Settings › Updates (whatsnew). Anchors are set in pages/updates/UpdatesCard.tsx. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'settings.updates', page: 'settings', anchor: 'settings.updates', title: 'updates.search.updates', crumbs: [], keywords: 'updates.kw.updates', min: 'basic' },
  { kind: 'setting', id: 'settings.updates.auto', page: 'settings', anchor: 'settings.updates.auto', title: 'updates.search.auto', crumbs: ['updates.card.title'], keywords: 'updates.kw.auto', min: 'advanced' },
  { kind: 'setting', id: 'settings.updates.channel', page: 'settings', anchor: 'settings.updates.channel', title: 'updates.search.channel', crumbs: ['updates.card.title'], keywords: 'updates.kw.channel', min: 'advanced' },
  {
    kind: 'feature',
    id: 'act.updates.check',
    page: 'settings',
    title: 'updates.search.check',
    crumbs: ['updates.card.title'],
    keywords: 'updates.kw.check',
    min: 'basic',
    action: (c) => {
      c.go('settings')
      return c.run(c.t('updates.run.check'), () => c.invoke('updates:check'))
    }
  }
])
