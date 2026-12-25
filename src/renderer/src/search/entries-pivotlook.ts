/** pivotlook: winter themes, snow and Settings › About (inspired by Pivot by aligorgu10). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'pivotlook.snow', page: 'settings', anchor: 'pivotlook.snow', title: 'pivotlook.snow.title', crumbs: ['settings.look.title'], keywords: 'pivotlook.kw.snow', min: 'basic' },
  { kind: 'setting', id: 'pivotlook.winter', page: 'settings', anchor: 'pivotlook.winter', title: 'pivotlook.winter.title', crumbs: ['settings.look.title', 'settings.look.theme'], keywords: 'pivotlook.kw.winter', min: 'basic' },
  { kind: 'setting', id: 'pivotlook.about', page: 'settings', anchor: 'pivotlook.about', title: 'pivotlook.about.title', crumbs: [], keywords: 'pivotlook.kw.about', min: 'basic' },
  { kind: 'setting', id: 'doctor.problem', page: 'settings', anchor: 'doctor.problem', title: 'doctor.problem.title', crumbs: ['pivotlook.about.title'], keywords: 'doctor.problem.kw', min: 'basic' }
])
