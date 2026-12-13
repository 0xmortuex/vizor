/**
 * latbadge: the Overlay page's part of the latency badges: the on/off switch (shown at every level) and,
 * in Advanced, the current present mode in plain words; the raw PresentMon value in Debug.
 */
import type { ReactNode } from 'react'
import { Timer } from 'lucide-react'
import type { OverlayMetrics } from '../../../shared/types'
import { latencyBadgesOn, type PresentModeTone } from '../../../shared/present-mode'
import { useI18n } from '../i18n'
import { Level, useLevel } from '../levels'
import { Card, Notice, Switch } from './ui'
import { SettingRow, StatusChip, type ChipTone } from './ds'
import { nodeMark, withNodes } from '../overlay-view'

const CHIP: Record<PresentModeTone, ChipTone> = { good: 'ok', warn: 'warn', neutral: 'info' }

/** Whether the badges are on now: the person's choice, else on in Advanced and off in Basic. */
export function useLatencyBadgesOn(choice: boolean | undefined): boolean {
  const { allows } = useLevel()
  return latencyBadgesOn(choice, allows('advanced'))
}

export function LatencyBadgeSwitch({ choice, onChange, searchId }: { choice: boolean | undefined; onChange: (v: boolean) => void; searchId: string }): ReactNode {
  const { t } = useI18n()
  const on = useLatencyBadgesOn(choice)
  // pdisplay: a setting row with the first sentence shown and the rest behind "More"
  return (
    <SettingRow searchId={searchId} title={t('latbadge.page.switch')} help={t('latbadge.page.switchDesc')}>
      <Switch checked={on} onChange={onChange} label={t('latbadge.page.switch')} />
    </SettingRow>
  )
}

export function LatencyBadgeCard({ choice, metrics, searchId }: { choice: boolean | undefined; metrics: OverlayMetrics | null; searchId: string }): ReactNode {
  const { t, fmt } = useI18n()
  const on = useLatencyBadgesOn(choice)
  const view = metrics?.presentMode ?? null
  return (
    <Card searchId={searchId} min="advanced" title={t('latbadge.card.title')} icon={Timer}>
      <div className="stack tight">
        {!on ? (
          <div className="small muted">{t('latbadge.card.off')}</div>
        ) : view === null ? (
          <div className="small muted">{t('latbadge.card.none')}</div>
        ) : (
          <>
            <div>{withNodes(t('latbadge.card.now', { mode: nodeMark('mode') }), { mode: <StatusChip tone={CHIP[view.tone]}>{t(`latbadge.mode.${view.kind}`)}</StatusChip> })}</div>
            <div className="small">{t(`latbadge.explain.${view.kind}`)}</div>
            <div className="small muted">{t('latbadge.card.share', { percent: fmt.percent(Math.round(view.share * 100)) })}</div>
            <Level min="debug">
              <div className="small muted mono">{t('latbadge.debug.raw', { raw: view.raw === '' ? t('latbadge.debug.empty') : view.raw })}</div>
              <div className="small muted mono">{t('latbadge.debug.detail', { kind: view.kind, frames: view.frames })}</div>
            </Level>
          </>
        )}
        <Notice tone="info" title={t('latbadge.card.reflexTitle')}>
          {t('latbadge.card.reflex')}
        </Notice>
      </div>
    </Card>
  )
}
