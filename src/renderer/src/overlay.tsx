/** Overlay window: only listens for metrics/settings/look/language (pushed by the main process); it never changes anything. */
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './overlay.css'
import type { AppData } from '../../shared/schemas'
import type { OverlayMetrics } from '../../shared/types'
import { on } from './api'
import { I18nProvider } from './i18n'
import { OverlayCard } from './overlay-view'
import { overlayCardLook, type OverlayLookInput } from '../../shared/overlay-look' // ovtheme
import type { ObsOverlay } from '../../shared/obs' // obs

function OverlayApp(): ReactNode {
  const [settings, setSettings] = useState<AppData['settings']['overlay'] | null>(null)
  const [metrics, setMetrics] = useState<OverlayMetrics | null>(null)
  const [look, setLook] = useState<OverlayLookInput | null>(null) // ovtheme: the app's theme, sent again whenever the settings change
  const [obs, setObs] = useState<ObsOverlay | null>(null) // obs: the REC dot and OBS's skipped frames (null = none)
  useEffect(() => {
    const offs = [on('overlay:settings', setSettings), on('overlay:metrics', setMetrics), on('overlay:look', setLook), on('overlay:obs', setObs)] // obs: overlay:obs
    return () => offs.forEach((o) => o())
  }, [])
  if (!settings || !look) return null
  return <OverlayCard settings={settings} metrics={metrics} now={metrics?.at ?? Date.now()} look={overlayCardLook(look, settings.colors ?? 'theme')} obs={obs} /> // obs: obs
}

const root = document.getElementById('root')
if (!root) throw new Error('#root missing')
createRoot(root).render(
  <StrictMode>
    <I18nProvider pushed>
      <OverlayApp />
    </I18nProvider>
  </StrictMode>
)
