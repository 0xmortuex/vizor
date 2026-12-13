// pivottools: the Pivot tools' state for the cards (read once, then kept up to date by the pivottools:state event)
import { useEffect, useState } from 'react'
import type { PivotState } from '../../../../shared/pivottools'
import { invoke, on } from '../../api'
import { errorMessage } from '../../errors'

export function usePivot(): { state: PivotState | null; error: string | null; setState: (s: PivotState) => void } {
  const [state, setState] = useState<PivotState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('pivottools:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    const off = on('pivottools:state', (s) => setState(s))
    return () => {
      alive = false
      off()
    }
  }, [])
  return { state, error, setState }
}
