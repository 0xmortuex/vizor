/**
 * The microphone meters, shared by every part of this window that shows them. The main process
 * keeps one subscription per window, so this window subscribes once, when its first user appears,
 * and unsubscribes when its last one goes: one page closing never silences another.
 */
import { useEffect, useRef } from 'react'
import type { MicMeters } from '../../shared/mic'
import { invoke, on } from './api'
import { useT } from './i18n'
import { useApp } from './state'

/**
 * Counts the users in this window; tells `setSubscribed` only on 0 -> 1 (true) and 1 -> 0 (false). `change` and
 * `release()` give back what `setSubscribed` returned when they called it (undefined when they did not), so the
 * caller can show its failure.
 */
export class MicMeterUsers<R> {
  private count = 0

  constructor(private readonly setSubscribed: (on: boolean) => R) {}

  /** Count one user in. `release` counts it out again (call it once). */
  hold(): { change: R | undefined; release: () => R | undefined } {
    this.count += 1
    const change = this.count === 1 ? this.setSubscribed(true) : undefined
    let held = true
    const release = (): R | undefined => {
      if (!held) throw new Error('mic meters: released twice')
      held = false
      this.count -= 1
      return this.count === 0 ? this.setSubscribed(false) : undefined
    }
    return { change, release }
  }
}

const users = new MicMeterUsers((subscribed) => invoke('mic:subscribe', subscribed))

/** Call `listener` with every meters update while `enabled`; keeps this window subscribed meanwhile. */
export function useMicMeters(listener: (m: MicMeters) => void, enabled = true): void {
  const { run } = useApp()
  const t = useT()
  const latest = useRef({ listener, run, label: t('layout.live.micMeters') })
  useEffect(() => {
    latest.current = { listener, run, label: t('layout.live.micMeters') }
  })
  useEffect(() => {
    if (!enabled) return undefined
    // a failed mic:subscribe becomes an error toast (run never hides it)
    const report = (p: Promise<unknown> | undefined): void => {
      if (p) void latest.current.run(latest.current.label, () => p)
    }
    const off = on('mic:meters', (m) => latest.current.listener(m))
    const hold = users.hold()
    report(hold.change)
    return () => {
      off()
      report(hold.release())
    }
  }, [enabled])
}
