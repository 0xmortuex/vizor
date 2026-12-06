import { useSyncExternalStore } from 'react'
import { useT } from '../i18n'
import type { NavPageId } from '../../../shared/nav'

const selected = new Map<NavPageId, string>()
const listeners = new Set<() => void>()

/** Remember a search destination before its page mounts; notify a page already on screen too. */
export function requestSearchTab(page: NavPageId, tab: string): void {
  selected.set(page, tab)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSearchTab<T extends string>(page: NavPageId, tabs: readonly T[], initial: T): [T, (tab: T) => void] {
  const t = useT()
  const tab = useSyncExternalStore(subscribe, () => selected.get(page) ?? initial)
  const valid = tabs.find((value) => value === tab)
  if (!valid) throw new Error(t('ui.search.unknownTab', { page, tab }))
  return [valid, (value) => requestSearchTab(page, value)]
}
