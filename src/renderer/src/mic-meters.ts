/**
 * The microphone meters, shared by every part of this window that shows them. The main process
 * keeps one subscription per window, so this window subscribes once, when its first user appears,
 * and unsubscribes when its last one goes: one page closing never silences another.
 */
import { useEffect, useRef } from 'react'
import type { MicMeters } from '../../shared/mic'
import { invoke, on } from './api'

/** Counts the users in this window; tells `setSubscribed` only on 0 -> 1 (true) and 1 -> 0 (false). */
export class MicMeterUsers {
  private count = 0

  constructor(private readonly setSubscribed: (on: boolean) => void) {}

  /** Count one user in. Returns the function that counts it out again (call it once). */
  hold(): () => void {
    this.count += 1
    if (this.count === 1) this.setSubscribed(true)
    let held = true
    return () => {
      if (!held) throw new Error('mic meters: released twice')
      held = false
      this.count -= 1
      if (this.count === 0) this.setSubscribed(false)
    }
  }
}

const users = new MicMeterUsers((subscribed) => void invoke('mic:subscribe', subscribed))

/** Call `listener` with every meters update while `enabled`; keeps this window subscribed meanwhile. */
export function useMicMeters(listener: (m: MicMeters) => void, enabled = true): void {
  const latest = useRef(listener)
  useEffect(() => {
    latest.current = listener
  })
  useEffect(() => {
    if (!enabled) return undefined
    const off = on('mic:meters', (m) => latest.current(m))
    const release = users.hold()
    return () => {
      off()
      release()
    }
  }, [enabled])
}
