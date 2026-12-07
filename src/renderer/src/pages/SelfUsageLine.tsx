// light: the Debug line "Vizor uses X MB memory, Y% CPU (last minute)" in Settings. It asks every 10 s while the
// window can be seen (the main process takes a sample only when asked) and stops while the window is hidden.
import { useEffect, useState, type ReactNode } from 'react'
import { APP_NAME } from '../../../shared/app'
import type { SelfUsage } from '../../../shared/self-usage'
import { errorMessage, invoke } from '../api'
import { useI18n } from '../i18n'

const ASK_EVERY_MS = 10_000

export function SelfUsageLine(): ReactNode {
  const { t, fmt } = useI18n()
  const [usage, setUsage] = useState<SelfUsage | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let timer: number | null = null
    const ask = (): void => {
      invoke('app:selfUsage').then(
        (u) => {
          if (!alive) return
          setUsage(u)
          setError(null)
        },
        (e: unknown) => alive && setError(errorMessage(e))
      )
    }
    const sync = (): void => {
      const want = alive && document.visibilityState !== 'hidden'
      if (want && timer === null) {
        ask()
        timer = window.setInterval(ask, ASK_EVERY_MS)
      } else if (!want && timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', sync)
      sync()
    }
  }, [])
  if (error !== null) return <p className="small muted" role="status" data-search-id="settings.selfUsage">{t('settings.self.failed', { error })}</p>
  if (usage === null) return null
  const memory = fmt.number(usage.memoryMB)
  const text =
    usage.cpuPct === null
      ? t('settings.self.first', { app: APP_NAME, memory })
      : t(usage.windowSec >= 55 ? 'settings.self.minute' : 'settings.self.seconds', {
          app: APP_NAME,
          memory,
          cpu: fmt.number(usage.cpuPct, { maximumFractionDigits: 1 }),
          seconds: fmt.number(usage.windowSec)
        })
  return (
    <p className="small muted" title={t('settings.self.note')} data-search-id="settings.selfUsage">
      {text}
    </p>
  )
}
