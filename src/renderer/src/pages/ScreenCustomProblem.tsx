// refresh: a custom resolution NVIDIA refused, with the user's choices (another rate, or reduced blanking)
import type { ReactNode } from 'react'
import type { CustomResolutionProblem, ScreenState, Size } from '../../../shared/screen'
import { invoke } from '../api'
import { useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { AsyncButton, Button, Notice } from '../components/ui'

const sizeText = (s: Size): string => `${s.width} x ${s.height}`

export function CustomProblemNotice({ problem, native, setState }: { problem: CustomResolutionProblem; native: Size | null; setState: (s: ScreenState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const size = { width: problem.size.width, height: problem.size.height }
  const tryAt = async (hz: number, timing: 'auto' | 'cvtRb'): Promise<void> => {
    const next = await run(t('screen.res.cp.applying'), () => invoke('screen:resCustom', size, hz, timing))
    if (next) setState(next)
  }
  // "Try at 60 Hz" first, then every other rate the monitor lists at its native size (the refused one left out).
  const others = problem.nativeRates.filter((hz) => hz !== 60 && !(hz === problem.refreshHz && problem.timing === 'auto'))
  const rates = problem.refreshHz === 60 && problem.timing === 'auto' ? others : [60, ...others]
  const nativeText = native ? sizeText(native) : ''
  return (
    <Notice tone="warn" title={t('screen.res.cp.title', { size: sizeText(problem.size), hz: problem.refreshHz })}>
      <div className="stack tight">
        <span>{problem.message}</span>
        <span>{t('screen.res.cp.body')}</span>
        <div className="row wrap">
          {rates.map((hz, i) => (
            <AsyncButton key={hz} size="small" variant={i === 0 ? 'primary' : 'default'} onRun={() => tryAt(hz, 'auto')}>
              {t('screen.res.cp.try', { hz })}
            </AsyncButton>
          ))}
          {problem.timing === 'auto' && problem.cvtRb?.ok && (
            <AsyncButton size="small" onRun={() => tryAt(problem.refreshHz, 'cvtRb')}>
              {t('screen.res.cp.cvtRb', { hz: problem.refreshHz })}
            </AsyncButton>
          )}
          <Button
            size="small"
            variant="ghost"
            onClick={() =>
              void run(t('screen.res.cp.dismiss'), () => invoke('screen:resCustomDismiss')).then((next) => {
                if (next) setState(next)
              })
            }
          >
            {t('screen.res.cp.dismiss')}
          </Button>
        </div>
        <span className="muted">
          {problem.nativeRates.length > 0
            ? t('screen.res.cp.rates', { size: nativeText, rates: problem.nativeRates.map((hz) => `${hz} Hz`).join(', ') })
            : t('screen.res.cp.ratesNone', { size: nativeText })}
        </span>
        {problem.timing === 'auto' && problem.cvtRb?.ok && <span className="muted">{t('screen.res.cp.cvtRbHint')}</span>}
        {problem.timing === 'auto' && problem.cvtRb && !problem.cvtRb.ok && <span className="muted">{t('screen.res.cp.cvtRbNo', { error: problem.cvtRb.error })}</span>}
        <Level min="debug">
          <div className="stack tight mono">
            <span>
              {problem.stage
                ? t('screen.res.cp.debugStage', { stage: problem.stage, code: problem.code ?? '-', timing: problem.timing })
                : t('screen.res.cp.debugNoStage', { timing: problem.timing })}
            </span>
            {problem.detail && <span>{t('screen.res.cp.debugSent', { detail: problem.detail })}</span>}
            {problem.cvtRb?.ok && <span>{t('screen.res.cp.debugCvt', { detail: problem.cvtRb.detail })}</span>}
          </div>
        </Level>
      </div>
    </Notice>
  )
}
