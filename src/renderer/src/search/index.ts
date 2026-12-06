/** The search registry with every registered entry loaded. Page agents import their entry files here. */
import './entries'

export { registerSearch, registeredSearch, type SearchContext, type SearchDef, type SettingDef, type FeatureDef } from './registry'
export { revealAnchor } from './highlight'
