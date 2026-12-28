import type { FoundFix } from '../../shared/error-text'
import { betterFix, errorFixFor } from '../../shared/friendly'
import type { EventChannel, EventMap, InvokeChannel, InvokeMap } from '../../shared/ipc'

export function invoke<C extends InvokeChannel>(channel: C, ...args: InvokeMap[C]['args']): Promise<InvokeMap[C]['result']> {
  return window.vizor.invoke(channel, ...args)
}

export function on<E extends EventChannel>(channel: E, listener: (payload: EventMap[E]) => void): () => void {
  return window.vizor.on(channel, listener)
}

/** Raises when something could not be put back, so a failed restore never says "restored". */
export async function restoreBoost(): Promise<void> {
  const r = await invoke('boost:restore')
  if (r.errors.length > 0) throw new Error(r.errors.join('; '))
}

export { errorMessage } from './errors'

/** The most of a text that is sent to be looked up (the channel takes 20000). */
const MAX_LOOKUP = 19000

/** What to do about an error text; general steps when nothing knows it. The text may come from this window or the main process, so both are asked. */
export async function findErrorFix(text: string): Promise<FoundFix> {
  const here = errorFixFor(text)
  let main: FoundFix | null = null
  try {
    main = await invoke('errors:fix', text.slice(0, MAX_LOOKUP))
  } catch (err) {
    // An error about showing an error would hide the first one: this window's own answer is used.
    console.error('errors:fix failed', err)
  }
  return betterFix(here, main) ?? { id: 'wrap', area: null }
}
