/**
 * xhairbasic: the Basic "Make your own" crosshair card (Crosshair page). A feature, not a setting: the card
 * is shown in Basic only (Advanced has the full designer), so it is listed only while the level is Basic.
 */
import { registerSearch } from './registry'

registerSearch([
  {
    kind: 'feature',
    id: 'xhairbasic.make',
    page: 'crosshair',
    title: 'crosshair.basic.searchTitle',
    crumbs: [],
    keywords: 'crosshair.basic.kw',
    min: 'basic',
    when: (s) => s.uiLevel === 'basic',
    // the card is near the top of the page in Basic, right after the crosshair's state
    action: (c) => c.go('crosshair')
  }
])
