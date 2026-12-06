/** Graphics driver check in the header search: the card on the Doctor page, and "Check now" as a feature. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'driver.card', page: 'doctor', anchor: 'driver.card', title: 'driver.search.card', crumbs: [], keywords: 'driver.search.kw', min: 'basic' },
  {
    kind: 'feature',
    id: 'act.driverCheck',
    page: 'doctor',
    title: 'driver.search.title',
    crumbs: [],
    keywords: 'driver.search.kw',
    min: 'basic',
    action: (c) =>
      c.run(c.t('driver.checkRun'), async () => {
        await c.invoke('driver:check')
        c.go('doctor')
      })
  }
])
