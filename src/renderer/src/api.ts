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
