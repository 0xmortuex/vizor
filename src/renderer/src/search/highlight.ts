/**
 * Scroll to and highlight the element a search result points at (`data-search-id`). The page is usually
 * being drawn when this starts, so it waits for the element to appear.
 */
import { REVEAL_VIEW_ATTR, REVEAL_VIEW_EVENT } from '../../../shared/layout' // layout
const WAIT_MS = 4000
const HIGHLIGHT_MS = 2600

function find(anchor: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-search-id="${CSS.escape(anchor)}"]`)
}

function show(el: HTMLElement): void {
  // Cards above it may still be loading and push it away when they grow: follow it until the highlight ends or the user scrolls.
  const follow = new ResizeObserver(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  const stop = (): void => follow.disconnect()
  for (const e of ['wheel', 'pointerdown', 'keydown'] as const) window.addEventListener(e, stop, { once: true, passive: true })
  // A setting can live inside a folded explanation or per-game section.
  for (let parent: HTMLElement | null = el; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true
    follow.observe(parent)
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el.setAttribute('data-search-hit', 'true')
  setTimeout(() => {
    stop()
    el.removeAttribute('data-search-hit')
  }, HIGHLIGHT_MS)
  // focus the control itself (keyboard users continue from it), or the element when it has none
  const control = el.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')
  if (control) control.focus({ preventScroll: true })
  else {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
    el.focus({ preventScroll: true })
  }
}

// layout: begin (an element in a hidden sub-view, e.g. a Settings group: ask that view to open)
function askView(el: HTMLElement): void {
  const view = el.closest<HTMLElement>(`[${REVEAL_VIEW_ATTR}][hidden]`)
  const id = view?.getAttribute(REVEAL_VIEW_ATTR)
  if (view && id) view.dispatchEvent(new CustomEvent(REVEAL_VIEW_EVENT, { detail: id, bubbles: true }))
}
// layout: end

/** Resolves once the element was shown; rejects with `notFound` when it did not appear in time. */
export function revealAnchor(anchor: string, notFound: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const now = find(anchor)
    if (now && !now.closest('[hidden]')) {
      show(now)
      resolve()
      return
    }
    if (now) askView(now) // layout
    const observer = new MutationObserver(() => {
      const el = find(anchor)
      if (!el) return
      if (el.closest('[hidden]')) {
        askView(el) // layout
        return
      }
      observer.disconnect()
      clearTimeout(timer)
      show(el)
      resolve()
    })
    const timer = setTimeout(() => {
      observer.disconnect()
      reject(new Error(notFound))
    }, WAIT_MS)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] })
  })
}
