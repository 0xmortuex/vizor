/** cs2clips: the CS2 kill clips state, following the main process ('cs2clips:state'). */
import { useEffect, useState } from 'react'
import type { Cs2ClipsState } from '../../../../shared/cs2clips'
import { errorMessage, invoke, on } from '../../api'

export function useCs2Clips(): { state: Cs2ClipsState | null; error: string | null; set: (s: Cs2ClipsState) => void } {
  const [state, setState] = useState<Cs2ClipsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('cs2clips:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    const off = on('cs2clips:state', setState)
    return () => {
      alive = false
      off()
    }
  }, [])
  return { state, error, set: setState }
}
