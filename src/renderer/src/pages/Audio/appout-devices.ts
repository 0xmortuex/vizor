/**
 * appout: the playback devices for a game rule's "Output device" choice. One read is shared by every
 * rule editor on the page (Audio › App volumes lists one per game) and kept for 30 s.
 */
import { useEffect, useState } from 'react'
import type { AppOutDevice } from '../../../../shared/appout'
import { errorMessage, invoke } from '../../api'

const KEEP_MS = 30_000
let cache: { at: number; read: Promise<{ devices: AppOutDevice[]; problem: string | null }> } | null = null

function readDevices(): Promise<{ devices: AppOutDevice[]; problem: string | null }> {
  if (cache && Date.now() - cache.at < KEEP_MS) return cache.read
  const read = invoke('appout:state').then(
    (s) => ({ devices: s.outputs, problem: s.supported ? null : s.problem }),
    (err: unknown) => ({ devices: [], problem: errorMessage(err) })
  )
  cache = { at: Date.now(), read }
  return read
}

/** The connected playback devices, and why they could not be read (shown next to the choice), or null. */
export function useAppOutOutputs(): { devices: AppOutDevice[]; problem: string | null; loaded: boolean } {
  const [v, setV] = useState<{ devices: AppOutDevice[]; problem: string | null; loaded: boolean }>({ devices: [], problem: null, loaded: false })
  useEffect(() => {
    let live = true
    void readDevices().then((r) => {
      if (live) setV({ ...r, loaded: true })
    })
    return () => {
      live = false
    }
  }, [])
  return v
}
