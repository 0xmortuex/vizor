/**
 * adshide: the "Hide while aiming" card on the Crosshair page. The switch and the button are Basic; the
 * mode and the delay are Advanced. The work happens in the main process (src/main/crosshair/ads-hide.ts).
 */
import type { ReactNode } from 'react'
import { Crosshair } from 'lucide-react'
import { ADS_BUTTONS, ADS_DELAY_LIMITS, ADS_MODES, DEFAULT_ADS_HIDE, type AdsHideSettings } from '../../../../shared/crosshair-schema'
import { invoke } from '../../api'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { Card, Field, Segmented, SwitchRow } from '../../components/ui'
import { StatusChip } from '../../components/ds'

export function AdsHideCard(): ReactNode {
  const { t } = useI18n()
  const { data, status, run } = useApp()
  const s = data.settings.crosshair
  const a = s.adsHide ?? DEFAULT_ADS_HIDE
  const save = (patch: Partial<AdsHideSettings>): void => {
    void run(t('adshide.card.saveAction'), () => invoke('settings:update', { crosshair: { ...s, adsHide: { ...a, ...patch } } }))
  }
  const delay = (v: string): void => {
    const n = Number(v)
    if (v === '' || !Number.isInteger(n)) return
    save({ delayMs: Math.max(ADS_DELAY_LIMITS.min, Math.min(ADS_DELAY_LIMITS.max, n)) })
  }
  const chip = !a.enabled ? (
    <StatusChip tone="off">{t('adshide.card.off')}</StatusChip>
  ) : status.crosshair.visible ? (
    <StatusChip tone="on">{t('adshide.card.watching')}</StatusChip>
  ) : (
    <StatusChip tone="info">{t('adshide.card.idle')}</StatusChip>
  )
  return (
    <Card title={t('adshide.card.title')} icon={Crosshair} className="span-all" searchId="adshide.card" actions={chip}>
      <div className="stack">
        <SwitchRow title={t('adshide.card.enable')} desc={t('adshide.card.enableDesc')} checked={a.enabled} onChange={(enabled) => save({ enabled })} searchId="adshide.enable" />
        <div className="grid cols-2">
          <Field label={t('adshide.card.button')} htmlFor="ads-button" hint={t('adshide.card.buttonHint')}>
            <select id="ads-button" className="input" value={a.button} disabled={!a.enabled} onChange={(e) => save({ button: e.target.value as AdsHideSettings['button'] })}>
              {ADS_BUTTONS.map((b) => (
                <option key={b} value={b}>
                  {t(`adshide.button.${b}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('adshide.card.delay')} htmlFor="ads-delay" hint={t('adshide.card.delayHint')} min="advanced" searchId="adshide.delay">
            <input id="ads-delay" className="input" type="number" min={ADS_DELAY_LIMITS.min} max={ADS_DELAY_LIMITS.max} step={10} value={a.delayMs} disabled={!a.enabled} onChange={(e) => delay(e.target.value)} />
          </Field>
        </div>
        <Field label={t('adshide.card.mode')} hint={a.mode === 'hold' ? t('adshide.card.modeHold') : t('adshide.card.modeToggle')} min="advanced" searchId="adshide.mode">
          <div>
            <Segmented
              label={t('adshide.card.modeLabel')}
              value={a.mode}
              options={ADS_MODES.map((m) => ({ value: m, label: t(`adshide.mode.${m}`) }))}
              onChange={(mode) => save({ mode })}
            />
          </div>
        </Field>
      </div>
    </Card>
  )
}
