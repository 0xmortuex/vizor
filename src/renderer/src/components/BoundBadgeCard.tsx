/**
 * bound: the Overlay page's part of the CPU-/GPU-limited badge: the on/off switch (every level) and, in
 * Advanced, what limits the FPS now in plain words with how it is decided; the raw shares in Debug.
 */
import type { ReactNode } from 'react'
import { Cpu } from 'lucide-react'
import type { OverlayMetrics } from '../../../shared/types'
import { boundBadgeOn, type BoundState } from '../../../shared/bound'
import { useI18n } from '../i18n'
import { Level, useLevel } from '../levels'
import { Card, Switch } from './ui'
import { SettingRow, StatusChip, type ChipTone } from './ds'
import { nodeMark, withNodes } from '../overlay-view'

const CHIP: Record<BoundState, ChipTone> = { cpu: 'warn', gpu: 'info', balanced: 'ok', cap: 'info' }

/** Whether the badge is on now: the person's choice, else on in Advanced and off in Basic. */
export function useBoundBadgeOn(choice: boolean | undefined): boolean {
  const { allows } = useLevel()
  return boundBadgeOn(choice, allows('advanced'))
}

export function BoundBadgeSwitch({ choice, onChange, searchId }: { choice: boolean | undefined; onChange: (v: boolean) => void; searchId: string }): ReactNode {
  const { t } = useI18n()
  const on = useBoundBadgeOn(choice)
  // pdisplay: a setting row with the first sentence shown and the rest behind "More"
  return (
    <SettingRow searchId={searchId} title={t('bound.page.switch')} help={t('bound.page.switchDesc')}>
      <Switch checked={on} onChange={onChange} label={t('bound.page.switch')} />
    </SettingRow>
  )
}

export function BoundBadgeCard({ choice, metrics, searchId }: { choice: boolean | undefined; metrics: OverlayMetrics | null; searchId: string }): ReactNode {
  const { t, fmt } = useI18n()
  const on = useBoundBadgeOn(choice)
  const live = metrics?.bound ?? null
  const pct = (v: number): string => fmt.percent(Math.round(v * 100))
  let body: ReactNode
  if (!on) body = <div className="small muted">{t('bound.card.off')}</div>
  else if (live === null) body = <div className="small muted">{t('bound.card.none')}</div>
  else if (live.status === 'unsupported') body = <div className="small muted">{t('bound.card.unsupported')}</div>
  else if (live.status === 'collecting') body = <div className="small muted">{t('bound.card.collecting')}</div>
  else {
    const v = live.view
    body = (
      <>
        <div>{withNodes(t('bound.card.now', { state: nodeMark('state') }), { state: <StatusChip tone={CHIP[v.state]}>{t(`bound.state.${v.state}`)}</StatusChip> })}</div>
        <div className="small">{t(`bound.explain.${v.state}`)}</div>
        <div className="small muted">{t('bound.card.gpuShare', { percent: pct(v.gpuShare) })}</div>
        {v.cpuShare !== null && <div className="small muted">{t('bound.card.cpuShare', { percent: pct(v.cpuShare) })}</div>}
        <Level min="debug">
          <div className="small muted mono">
            {t('bound.debug.raw', {
              gpu: fmt.number(v.gpuShare, { maximumFractionDigits: 3 }),
              cpu: v.cpuShare === null ? t('bound.debug.na') : fmt.number(v.cpuShare, { maximumFractionDigits: 3 }),
              fps: fmt.number(Math.round(v.fps)),
              frames: v.frames
            })}
          </div>
        </Level>
      </>
    )
  }
  return (
    <Card searchId={searchId} min="advanced" title={t('bound.card.title')} icon={Cpu}>
      <div className="stack">
        {body}
        <div className="small faint">{t('bound.card.how')}</div>
      </div>
    </Card>
  )
}
