/** obs: the OBS state, following the main process ('obs:state'). */
import { useEffect, useState } from 'react'
import type { ObsState } from '../../../../shared/obs'
import { errorMessage, invoke, on } from '../../api'

export function useObs(): { state: ObsState | null; error: string | null; set: (s: ObsState) => void } {
  const [state, setState] = useState<ObsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('obs:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    const off = on('obs:state', setState)
    return () => {
      alive = false
      off()
    }
  }, [])
  return { state, error, set: setState }
}
