/**
 * Which fix an error text gets. Electron passes only an error's message to the window, and many errors are kept
 * as text in a status, so the key would be lost on the way. The translator (i18n/index.ts) therefore notes every
 * error text it makes together with its key, and this looks the text up again. The words are never interpreted:
 * a text is found because this process made it, in whatever language. Errors that come from Windows or Node are
 * recognised by their codes (friendly.ts).
 */
import { areaOf, fixForKey, type FixId } from './error-fixes'

export type TextParams = Readonly<Record<string, string | number>>

/** An error text as its key and values, so another process can write it in its own language. */
export interface ErrorSource {
  key: string
  params?: TextParams
}

export interface FoundFix {
  id: FixId
  /** The area of the key ("bypass"), for a fix that opens the feature's own page; null for an error recognised by its code. */
  area: string | null
}

/** The most texts kept. shortcut: an error shown again after this many others gets the general steps; raise it if that is ever seen. */
const MAX_NOTED = 500
/** A shorter text ("rejected") is only matched whole: inside another text it could be a chance word. */
const MIN_INSIDE = 12

const noted = new Map<string, ErrorSource>()

/** Called by the translator for every text; only error texts are kept. */
export function noteErrorText(key: string, params: TextParams | undefined, text: string): void {
  if (fixForKey(key) === undefined) return
  noted.delete(text)
  noted.set(text, params ? { key, params } : { key })
  if (noted.size > MAX_NOTED) noted.delete(noted.keys().next().value as string)
}

/** The key and values of exactly this text, when this process made it. */
export function errorSourceOf(text: string): ErrorSource | undefined {
  return noted.get(text)
}

/**
 * The fix of the most telling error in a text, which may hold several ("Overlay: The game could not be ..."):
 * one with a fix of its own, then one whose sentence says it all. Of two alike the inner one, which is the cause,
 * then the longest. `wrap` = only a text around an unknown error.
 */
export function notedFix(text: string): FoundFix | null {
  const rank = (id: FixId): number => (id === 'wrap' ? 0 : id === 'own' ? 1 : 2)
  let best: { found: FoundFix; rank: number; part: string } | null = null
  for (const [part, { key }] of noted) {
    if (part !== text && (part.length < MIN_INSIDE || !text.includes(part))) continue
    const id = fixForKey(key) as FixId
    const r = rank(id)
    const better = best === null || r > best.rank || (r === best.rank && (best.part.includes(part) || (part.length > best.part.length && !part.includes(best.part))))
    if (better) best = { found: { id, area: areaOf(key) }, rank: r, part }
  }
  return best === null ? null : best.found
}
