/** Settings › Vex link in the header search ("Tell Vex what I'm playing"). */
import { registerSearch } from './registry'

registerSearch([{ kind: 'setting', id: 'vexlink.toggle', page: 'settings', anchor: 'vexlink.toggle', title: 'vexlink.search.title', crumbs: ['vexlink.title'], keywords: 'vexlink.search.kw', min: 'basic' }])
