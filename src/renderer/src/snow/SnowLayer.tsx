/**
 * pivotlook: snow inside Vizor's main window (inspired by Pivot by aligorgu10).
 *
 * The canvas exists only while the snow falls. It stops completely (the scheduler cancels its animation
 * frame and the canvas is removed) while the window is minimized or hidden in the tray (the main process
 * says so with 'pivotlook:shown'; the page's own visibility is not reliable there), while a game is running,
 * and when Windows asks for reduced motion. It never takes clicks and
 * sits under dialogs, toasts and the search results (snow.css).
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { effectiveSnowDensity, snowPause, SnowScheduler, type SnowDensity, type SnowPause } from '../../../shared/snow'
import type { ThemeId } from '../../../shared/themes'
import { on } from '../api'
import { useApp } from '../state'
import { useT } from '../i18n'
import { readSnowColours, SnowField } from './snow-field'
import './snow.css'

/**
 * Whether the main process says the window can be seen (false while minimized or in the tray). Subscribed
 * when this module loads, before the page has finished loading, so the first state is never missed.
 */
let windowShown = true
const shownListeners = new Set<() => void>()
on('pivotlook:shown', (v) => {
  windowShown = v
  for (const l of shownListeners) l()
})
export function useWindowShown(): boolean {
  return useSyncExternalStore(
    (cb) => {
      shownListeners.add(cb)
      return () => void shownListeners.delete(cb)
    },
    () => windowShown
  )
}

export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible')
  useEffect(() => {
    const on = (): void => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return visible
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const on = (): void => setReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}

/** Why the snow is paused right now (or null when it falls), for the main window and the Settings note. */
export function useSnowPause(): SnowPause | null {
  const { data, status } = useApp()
  const density = effectiveSnowDensity(data.settings.snow, data.settings.theme)
  const shown = useWindowShown()
  const pageVisible = usePageVisible()
  return snowPause({ density, pageVisible: shown && pageVisible, gameRunning: status.runningGames.length > 0, reducedMotion: useReducedMotion() })
}

function SnowCanvas({ density, theme }: { density: SnowDensity; theme: ThemeId }): ReactNode {
  const ref = useRef<HTMLCanvasElement>(null)
  const field = useRef<SnowField | null>(null)
  const { run } = useApp()
  const t = useT()

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let scheduler: SnowScheduler | null = null
    const onResize = (): void => field.current?.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio || 1)
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error(t('pivotlook.snow.noCanvas'))
      const f = new SnowField(ctx, density, () => readSnowColours(canvas))
      field.current = f
      onResize()
      scheduler = new SnowScheduler({
        requestFrame: (cb) => window.requestAnimationFrame(cb),
        cancelFrame: (id) => window.cancelAnimationFrame(id),
        step: (dt) => f.step(dt),
        clear: () => f.clear()
      })
      scheduler.setRunning(true)
    } catch (err) {
      void run(t('pivotlook.snow.title'), () => Promise.reject(err))
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      scheduler?.setRunning(false)
      field.current = null
    }
    // the field is made once per mount; density and colours change in place below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => field.current?.setDensity(density), [density])
  useEffect(() => field.current?.coloursChanged(), [theme])

  return <canvas ref={ref} className="snow-layer" aria-hidden="true" />
}

export function SnowLayer(): ReactNode {
  const { data } = useApp()
  const pause = useSnowPause()
  const density = effectiveSnowDensity(data.settings.snow, data.settings.theme)
  const falling = pause === null
  useEffect(() => {
    const root = document.documentElement
    if (falling) root.dataset['snow'] = 'on'
    else delete root.dataset['snow']
  }, [falling])
  return falling ? <SnowCanvas density={density} theme={data.settings.theme} /> : null
}
