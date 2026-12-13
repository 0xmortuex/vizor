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
import { Card, Segmented, Switch } from '../../components/ui'
import { Rows, SettingRow, StatusChip } from '../../components/ds'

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
      {/* pdisplay: setting rows with every control in the right-hand column */}
      <Rows>
        <SettingRow title={t('adshide.card.enable')} help={t('adshide.card.enableDesc')} searchId="adshide.enable">
          <Switch checked={a.enabled} label={t('adshide.card.enable')} onChange={(enabled) => save({ enabled })} />
        </SettingRow>
        <SettingRow title={t('adshide.card.button')} desc={t('adshide.card.buttonHint')}>
          <select id="ads-button" className="input" aria-label={t('adshide.card.button')} value={a.button} disabled={!a.enabled} onChange={(e) => save({ button: e.target.value as AdsHideSettings['button'] })}>
            {ADS_BUTTONS.map((b) => (
              <option key={b} value={b}>
                {t(`adshide.button.${b}`)}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow title={t('adshide.card.delay')} help={t('adshide.card.delayHint')} min="advanced" searchId="adshide.delay">
          <input id="ads-delay" className="input" type="number" aria-label={t('adshide.card.delay')} min={ADS_DELAY_LIMITS.min} max={ADS_DELAY_LIMITS.max} step={10} value={a.delayMs} disabled={!a.enabled} onChange={(e) => delay(e.target.value)} />
        </SettingRow>
        <SettingRow title={t('adshide.card.mode')} help={a.mode === 'hold' ? t('adshide.card.modeHold') : t('adshide.card.modeToggle')} min="advanced" searchId="adshide.mode">
          <Segmented
            label={t('adshide.card.modeLabel')}
            value={a.mode}
            options={ADS_MODES.map((m) => ({ value: m, label: t(`adshide.mode.${m}`) }))}
            onChange={(mode) => save({ mode })}
          />
        </SettingRow>
      </Rows>
    </Card>
  )
}
