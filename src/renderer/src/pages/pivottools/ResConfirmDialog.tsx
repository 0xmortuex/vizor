// pivottools: "Keep this resolution?" with a countdown. Nothing pressed = the mode before comes back by itself
// (the main process runs the timer, so this dialog only shows it). Esc and the backdrop mean "Go back now".
import { useEffect, useState, type ReactNode } from 'react'
import './pivottools.css'
import { modeText, RES_CONFIRM_SECONDS } from '../../../../shared/pivottools'
import type { ScreenState } from '../../../../shared/screen'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Modal } from '../../components/ui'
import { usePivot } from './usePivot'

export function ResConfirmDialog({ onSettled }: { onSettled: (s: ScreenState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const { state } = usePivot()
  const [now, setNow] = useState(() => Date.now())
  const pending = state?.pending ?? null
  const after = pending?.after ?? null
  const [wasPending, setWasPending] = useState(false)

  useEffect(() => {
    if (pending === null) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [pending])

  // When the change is settled (kept, put back by the button or by the timer), the page reads the display again.
  useEffect(() => {
    if (pending !== null) {
      setWasPending(true)
      return
    }
    if (!wasPending) return
    setWasPending(false)
    void run(t('pivottools.res.confirmTitle'), () => invoke('screen:get')).then((s) => s && onSettled(s))
  }, [pending, wasPending, onSettled, run, t])

  if (pending === null || after === null) return null
  const seconds = pending.deadline > 0 ? Math.max(0, Math.ceil((pending.deadline - now) / 1000)) : RES_CONFIRM_SECONDS
  const revert = (): Promise<unknown> => run(t('pivottools.res.revertNow'), () => invoke('pivottools:resRevert'))

  return (
    <Modal
      title={t('pivottools.res.confirmTitle')}
      onClose={() => void revert()}
      footer={
        <>
          <AsyncButton variant="ghost" onRun={revert}>
            {t('pivottools.res.revertNow')}
          </AsyncButton>
          <AsyncButton variant="primary" onRun={() => run(t('pivottools.res.keep'), () => invoke('pivottools:resKeep'))}>
            {t('pivottools.res.keep')}
          </AsyncButton>
        </>
      }
    >
      <p aria-live="polite">{t('pivottools.res.confirmBody', { mode: modeText(after), before: modeText(pending.before), seconds })}</p>
      <div className="pivot-countdown" role="progressbar" aria-valuemin={0} aria-valuemax={RES_CONFIRM_SECONDS} aria-valuenow={seconds} aria-label={t('pivottools.res.confirmTitle')}>
        <span style={{ width: `${(seconds / RES_CONFIRM_SECONDS) * 100}%` }} />
      </div>
    </Modal>
  )
}
