/** The updater's state for the Settings card and the Dashboard's "What's new" card: read once, then follow 'updates:state'. */
import { useEffect, useState } from 'react'
import type { UpdatesSnapshot } from '../../../../shared/updates'
import { errorMessage, invoke, on } from '../../api'

export function useUpdates(): { snapshot: UpdatesSnapshot | null; error: string | null; set: (s: UpdatesSnapshot) => void } {
  const [snapshot, setSnapshot] = useState<UpdatesSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const off = on('updates:state', (s) => {
      if (alive) setSnapshot(s)
    })
    invoke('updates:get').then(
      (s) => alive && setSnapshot(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    return () => {
      alive = false
      off()
    }
  }, [])
  return { snapshot, error, set: setSnapshot }
}

/** A one-shot "open the full changelog" request from the Dashboard card; the Settings card reads it once when it mounts. */
let changelogWanted = false

export function requestChangelog(): void {
  changelogWanted = true
}

export function takeChangelogRequest(): boolean {
  const w = changelogWanted
  changelogWanted = false
  return w
}
