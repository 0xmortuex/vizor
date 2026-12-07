// hvci: begin
/**
 * Memory integrity (HVCI) advice that depends on the person's games.
 *
 * Some anti-cheats are documented to need Windows' Memory integrity on (the bundled anti-cheat
 * table's `memoryIntegrity.neededBy`, each line with its source and review date). When a game in
 * the library uses one of them, Vizor never suggests turning Memory integrity off: it says it is
 * kept on because of that game, or, when it is off, that the game needs it on and where the
 * setting is. With no such game the existing advice stays as it was.
 *
 * Advice only: Vizor reads this setting and never changes it. No Node modules: the renderer may import this file.
 */
import type { AcTable } from './acgate'
import type { MessageKey, Translate } from './i18n'

/** A library game and the table product of its anti-cheat (null: none known). */
export interface HvciGame {
  name: string
  productId: string | null
}

/** One library game whose anti-cheat is documented to need Memory integrity on. */
export interface HvciNeed {
  game: string
  productId: string
  /** The anti-cheat's name as the table gives it ("Riot Vanguard"). */
  product: string
  /** The table's own (English) citation: what the vendor says, where, and when it was reviewed. */
  text: string
  source: string
  reviewed: string
}

/** The library games that need Memory integrity on, in library order. A product the table does not know raises (parseAcTable already refuses such a table). */
export function hvciNeeds(table: AcTable, games: readonly HvciGame[]): HvciNeed[] {
  const out: HvciNeed[] = []
  for (const g of games) {
    if (g.productId === null) continue
    const line = table.memoryIntegrity.neededBy.find((e) => e.product === g.productId)
    if (!line) continue
    const product = table.products.find((p) => p.id === line.product)
    if (!product) throw new Error(`anti-cheat table: memoryIntegrity.neededBy names the unknown product "${line.product}"`)
    out.push({ game: g.name, productId: product.id, product: product.name, text: line.text, source: line.source, reviewed: line.reviewed })
  }
  return out
}

/** Why each product needs it, in plain words and the person's language. A product added to the table later falls back to the table's own text. */
export const HVCI_WHY: Readonly<Record<string, Extract<MessageKey, `boost.setup.hvci.why.${string}`>>> = {
  vanguard: 'boost.setup.hvci.why.vanguard',
  faceit: 'boost.setup.hvci.why.faceit'
}

/** "Valorant (Riot Vanguard), League of Legends (Riot Vanguard)". */
export function hvciGameList(needs: readonly HvciNeed[], t: Translate): string {
  return needs.map((n) => t('boost.setup.hvci.gameWithAc', { game: n.game, anticheat: n.product })).join(', ')
}

/** One plain sentence per anti-cheat involved. */
export function hvciWhy(needs: readonly HvciNeed[], t: Translate): string {
  const seen = new Map<string, HvciNeed>()
  for (const n of needs) if (!seen.has(n.productId)) seen.set(n.productId, n)
  return [...seen.values()]
    .map((n) => {
      const key = HVCI_WHY[n.productId]
      return key ? t(key) : n.text
    })
    .join(' ')
}

/** The citations for the Debug level / logs: "Riot Vanguard: <source> (reviewed <date>)". */
export function hvciSources(needs: readonly HvciNeed[], t: Translate): string {
  const seen = new Map<string, HvciNeed>()
  for (const n of needs) if (!seen.has(n.productId)) seen.set(n.productId, n)
  return [...seen.values()].map((n) => t('boost.setup.hvci.source', { product: n.product, source: n.source, date: n.reviewed })).join(' ')
}

/**
 * The Boost page's "Windows settings" info row advice for Memory integrity. null when no library
 * game needs it (the caller keeps its usual advice).
 */
export function memoryIntegrityInfoAdvice(state: 'on' | 'off' | 'unknown', needs: readonly HvciNeed[], t: Translate): string | null {
  if (needs.length === 0) return null
  const p = { games: hvciGameList(needs, t), why: hvciWhy(needs, t) }
  if (state === 'on') return t('tune.info.hvci.adviceKeptOn', p)
  if (state === 'off') return t('tune.info.hvci.adviceTurnOn', p)
  return t('tune.info.hvci.adviceCheck', p)
}
// hvci: end
