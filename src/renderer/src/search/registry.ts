/**
 * The search registry (docs/DESIGN.md "Search"). Pages register their settings and features here; the
 * header search (components/SearchBar.tsx) adds every page and the person's games, then ranks with
 * src/shared/search.ts.
 *
 * A setting points at an element on its page: give that element `data-search-id="<anchor>"` (the Card,
 * SettingRow, BigToggleCard and Tile components take a `searchId` prop for it). Choosing the result opens the
 * page (and Audio tab), scrolls to the element and highlights it. A feature runs an action instead.
 *
 * Texts are i18n keys, so the search follows the language: `title` and every `crumbs` key are translated;
 * `keywords` is a key whose text is a comma-separated list (`ui.kw.*`), searched in the active language and
 * in English.
 */
import type { AudioTab } from '../../../shared/audio-hub'
import type { MessageKey } from '../../../shared/i18n'
import type { DetailLevel } from '../../../shared/levels'
import type { NavPageId } from '../../../shared/nav'
import { assertUniqueIds } from '../../../shared/search'
import type { InvokeChannel, InvokeMap } from '../../../shared/ipc'

/** What a feature's action can use. */
export interface SearchContext {
  /** The renderer's invoke (api.ts). */
  invoke: <C extends InvokeChannel>(channel: C, ...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']>
  go: (page: NavPageId, gameId?: string) => void
  /** Run a main-process call; failures become an error toast (state.tsx run). */
  run: <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>
  t: (key: MessageKey) => string
  raiseTo: (level: DetailLevel) => Promise<unknown>
  openWizard: () => void
}

interface SearchDefBase {
  /** Unique over the registry, e.g. "settings.look.theme". */
  id: string
  title: MessageKey
  /** The words after the page name in the breadcrumb ("Settings › Theme and look › Theme"). */
  crumbs: readonly MessageKey[]
  /** A `ui.kw.*` style key: comma-separated search words. */
  keywords: MessageKey
  /** The level the setting or feature needs. */
  min: DetailLevel
  /** The page it lives on (also the first word of the breadcrumb). */
  page: NavPageId
}

export interface SettingDef extends SearchDefBase {
  kind: 'setting'
  /** The `data-search-id` of the element to scroll to; absent: just open the page (and tab). */
  anchor?: string
  /** For the Audio page: the tab to open. */
  audioTab?: AudioTab
  /** A section of Network, Tools or Doctor to select before revealing the anchor. */
  tab?: string
}

export interface FeatureDef extends SearchDefBase {
  kind: 'feature'
  /** Hidden when this says no (a "turn Debug off" while it is off). */
  when?: (s: { level: DetailLevel; debugOn: boolean; uiLevel: 'basic' | 'advanced' }) => boolean
  action: (ctx: SearchContext) => unknown
}

export type SearchDef = SettingDef | FeatureDef

const registry: SearchDef[] = []

/** Add entries to the search. A duplicate id is raised: every id is unique. */
export function registerSearch(defs: readonly SearchDef[]): void {
  assertUniqueIds([...registry, ...defs])
  registry.push(...defs)
}

export function registeredSearch(): readonly SearchDef[] {
  return registry
}
