/**
 * The design system's edges (src/shared/themes.ts designVars): with every theme and both contrast modes,
 * an interactive control's outline is at least 3:1 against the card and the page, and a card's outline is
 * a visible step (1.5:1) against both, so cards no longer vanish on the darker 'dark-cards' surfaces.
 * Every row-icon tint has 3:1 on the card and on its own badge.
 */
import { describe, expect, it } from 'vitest'
import { contrast, designVars, mix, EDGE_CARD_RATIO, EDGE_CONTROL_RATIO, THEME_CONTRASTS, THEME_IDS, themeSwatch, TINT_GROUPS, TINT_RATIO } from '../src/shared/themes'

describe('design edges', () => {
  for (const mode of THEME_CONTRASTS) {
    for (const id of THEME_IDS) {
      it(`${id} (${mode})`, () => {
        const v = designVars(id, mode)
        const sw = themeSwatch(id, mode)
        const backs = [v['--surface-card'], sw.bg]
        for (const b of backs) {
          expect(contrast(v['--edge-control'], b)).toBeGreaterThanOrEqual(EDGE_CONTROL_RATIO)
          expect(contrast(v['--edge-card'], b)).toBeGreaterThanOrEqual(EDGE_CARD_RATIO)
        }
        // a tinted row icon is visible on the card and on its own badge
        for (const g of TINT_GROUPS) {
          expect(contrast(v[`--tint-${g}`], v['--surface-card']), g).toBeGreaterThanOrEqual(TINT_RATIO)
          expect(contrast(v[`--tint-${g}`], v[`--tint-${g}-bg`]), g).toBeGreaterThanOrEqual(TINT_RATIO)
          // planc: the sidebar's group icons (shell.css: card 55% over bg)
          expect(contrast(v[`--tint-${g}`], mix(sw.bg, v['--surface-card'], 0.55)), `${g} sidebar`).toBeGreaterThanOrEqual(TINT_RATIO)
        }
      })
    }
  }
})
