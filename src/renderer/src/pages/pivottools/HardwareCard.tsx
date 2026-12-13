// pivottools: "This PC": the graphics cards, displays and microphones Vizor found, and which features work with
// them. Shown in the setup wizard (Requirements) and on the Doctor page. Reads only.
import { useEffect, useState, type ReactNode } from 'react'
import './pivottools.css'
import { Cpu, RefreshCw } from 'lucide-react'
import type { HardwareSummary, HwRead, HwVerdict } from '../../../../shared/pivottools'
import { invoke } from '../../api'
import { errorMessage } from '../../errors'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Card, Notice, Spinner } from '../../components/ui'
import { StatusChip, type ChipTone } from '../../components/ds'

const TONE: Record<HwVerdict, ChipTone> = { yes: 'ok', no: 'off', unknown: 'warn' }

export function HardwareCard({ compact = false }: { compact?: boolean }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [hw, setHw] = useState<HardwareSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('pivottools:hardware').then(
      (s) => alive && setHw(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [])

  function list<T>(r: HwRead<T[]>, line: (v: T) => string): ReactNode {
    if (!r.ok) return <span className="small muted">{t('pivottools.hw.readFailed', { error: r.error })}</span>
    if (r.value.length === 0) return <span className="small muted">{t('pivottools.hw.none')}</span>
    return (
      <ul className="pivot-hw-list">
        {r.value.map((v, i) => (
          <li key={i}>{line(v)}</li>
        ))}
      </ul>
    )
  }

  const body = (
    <div className="stack">
      {!compact && <p className="small muted">{t('pivottools.hw.sub')}</p>}
      {error && <Notice tone="danger">{error}</Notice>}
      {!error && !hw && <Spinner label={t('pivottools.hw.loading')} />}
      {hw && (
        <>
          <dl className="pivot-hw-facts">
            <dt>{t('pivottools.hw.gpus')}</dt>
            <dd>{list(hw.gpus, (g) => g.name)}</dd>
            <dt>{t('pivottools.hw.displays')}</dt>
            <dd>
              {list(hw.displays, (d) => `${d.device.replace(/^\\\\\.\\/, '')}${d.primary ? ` (${t('pivottools.hw.primary')})` : ''}: ${t('pivottools.hw.display', { width: d.width, height: d.height, hz: d.hz, maxHz: d.maxHz })}`)}
            </dd>
            <dt>{t('pivottools.hw.mics')}</dt>
            <dd>{list(hw.mics, (m) => m)}</dd>
            <dt>{t('pivottools.hw.cable')}</dt>
            <dd>{hw.cable === null ? t('pivottools.hw.verdict.unknown') : hw.cable ? t('pivottools.hw.cableYes') : t('pivottools.hw.cableNo')}</dd>
          </dl>
          <strong>{t('pivottools.hw.features')}</strong>
          <ul className="pivot-hw-features">
            {hw.features.map((f) => (
              <li key={f.id}>
                <span className="grow">
                  {t(`pivottools.hw.feature.${f.id}`)}
                  {f.why && <span className="small muted"> {t(`pivottools.hw.why.${f.why}`)}</span>}
                </span>
                <StatusChip tone={TONE[f.verdict]}>{t(`pivottools.hw.verdict.${f.verdict}`)}</StatusChip>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )

  const refresh = (
    <AsyncButton
      size="small"
      variant="ghost"
      icon={RefreshCw}
      onRun={async () => {
        const next = await run(t('pivottools.hw.loading'), () => invoke('pivottools:hardwareRefresh'))
        if (next) setHw(next)
      }}
    >
      {t('pivottools.hw.refresh')}
    </AsyncButton>
  )

  if (compact)
    return (
      <section className="stack tight" aria-label={t('pivottools.hw.title')}>
        <strong>{t('pivottools.hw.title')}</strong>
        {body}
      </section>
    )
  return (
    <Card searchId="pivottools.hardware" title={t('pivottools.hw.title')} icon={Cpu} actions={refresh}>
      {body}
    </Card>
  )
}
