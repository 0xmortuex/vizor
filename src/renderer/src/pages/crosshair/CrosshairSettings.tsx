import { useEffect, useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { crosshairName, STOCK_CROSSHAIRS } from '../../../../shared/crosshair-presets'
import { CROSSHAIR_LIMITS, type DisplayInfo } from '../../../../shared/schemas'
import { errorMessage, invoke } from '../../api'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { Button, HotkeyInput, Notice, Switch } from '../../components/ui'
import { SettingRow } from '../../components/ds' // pdisplay

export function CrosshairSettings(): ReactNode {
  const { t, fmt } = useI18n()
  const { data, status, run } = useApp()
  const s = data.settings.crosshair
  const [displays, setDisplays] = useState<DisplayInfo[] | null>(null)
  const [displayError, setDisplayError] = useState<string | null>(null)
  const load = (): void => {
    invoke('crosshair:displays').then(
      (d) => {
        setDisplays(d)
        setDisplayError(null)
      },
      (e: unknown) => setDisplayError(errorMessage(e))
    )
  }
  useEffect(load, [])
  const save = (patch: Partial<typeof s>): void => {
    void run(t('crosshair.settings.saveAction'), () => invoke('settings:update', { crosshair: { ...s, ...patch } }))
  }
  const chosenGone = s.displayId !== null && displays !== null && !displays.some((d) => d.id === s.displayId)
  const lim = CROSSHAIR_LIMITS.offset
  const offset = (v: string, axis: 'offsetX' | 'offsetY'): void => {
    const n = Number(v)
    if (v === '' || !Number.isInteger(n)) return
    save({ [axis]: Math.max(lim.min, Math.min(lim.max, n)) })
  }
  const defaultMissing = s.defaultPresetId !== null && !data.crosshairs.some((c) => c.id === s.defaultPresetId) && !STOCK_CROSSHAIRS.some((c) => c.id === s.defaultPresetId)
  // planc step 6a: bare Advanced rows for the Options fold (AdsHide.tsx); every control in the right-hand column, the long hints behind More
  return (
    <>
      <SettingRow min="advanced" tone={status.hotkeys.crosshair ? 'warn' : undefined} title={t('crosshair.settings.hotkey')} help={t('crosshair.settings.hotkeyHint')} extra={status.hotkeys.crosshair && <Notice tone="warn">{status.hotkeys.crosshair}</Notice>}>
        <HotkeyInput label={t('crosshair.settings.hotkeyLabel')} value={s.hotkey} onChange={(hotkey) => save({ hotkey })} />
      </SettingRow>
      <SettingRow min="advanced" tone={defaultMissing ? 'warn' : undefined} title={t('crosshair.settings.default')} help={t('crosshair.settings.defaultHint')} extra={defaultMissing && <Notice tone="warn">{t('crosshair.settings.defaultDeleted')}</Notice>}>
        <select id="xh-default" className="input" aria-label={t('crosshair.settings.default')} value={s.defaultPresetId ?? ''} onChange={(e) => save({ defaultPresetId: e.target.value === '' ? null : e.target.value })}>
          <option value="">{t('crosshair.settings.noneChosen')}</option>
          {defaultMissing && <option value={s.defaultPresetId ?? ''}>{t('crosshair.deletedCrosshair')}</option>}
          {data.crosshairs.length > 0 && (
            <optgroup label={t('crosshair.yourCrosshairs')}>
              {data.crosshairs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={t('crosshair.stockCrosshairs')}>
            {STOCK_CROSSHAIRS.map((c) => (
              <option key={c.id} value={c.id}>
                {crosshairName(c, t)}
              </option>
            ))}
          </optgroup>
        </select>
      </SettingRow>
      <SettingRow min="advanced" title={t('crosshair.settings.startMinimized')} help={t('crosshair.settings.startMinimizedDesc')}>
        <Switch checked={data.settings.startMinimized} label={t('crosshair.settings.startMinimized')} onChange={(v) => void run(t('common.save'), () => invoke('settings:update', { startMinimized: v }))} />
      </SettingRow>
      <SettingRow
        min="advanced"
        tone={chosenGone || displayError || (displays !== null && displays.length === 0) ? 'danger' : undefined}
        title={t('crosshair.settings.display')}
        help={t('crosshair.settings.displayHint')}
        extra={
          (chosenGone || displayError || (displays !== null && displays.length === 0)) && (
            <div className="stack tight">
              {chosenGone && <Notice tone="danger">{t('crosshair.settings.chosenGone')}</Notice>}
              {displayError && <Notice tone="danger" title={t('crosshair.settings.listError')}>{displayError}</Notice>}
              {displays !== null && displays.length === 0 && <Notice tone="danger" title={t('crosshair.settings.noDisplayTitle')}>{t('crosshair.settings.noDisplayBody')}</Notice>}
            </div>
          )
        }
      >
        <Button iconOnly icon={RefreshCw} aria-label={t('crosshair.settings.lookAgain')} title={t('crosshair.settings.lookAgain')} onClick={load} />
        <select
          id="xh-display"
          className="input"
          aria-label={t('crosshair.settings.display')}
          value={s.displayId === null ? '' : String(s.displayId)}
          onChange={(e) => save({ displayId: e.target.value === '' ? null : Number(e.target.value) })}
        >
          <option value="">{t('crosshair.settings.automatic')}</option>
          {chosenGone && <option value={String(s.displayId)}>{t('crosshair.settings.notConnectedOption')}</option>}
          {(displays ?? []).map((d) => (
            <option key={d.id} value={String(d.id)}>
              {d.label}
            </option>
          ))}
        </select>
      </SettingRow>
      <SettingRow min="advanced" title={t('crosshair.settings.offsetX')} help={t('crosshair.settings.offsetXHint')}>
        <input id="xh-ox" className="input xh-num" type="number" aria-label={t('crosshair.settings.offsetX')} min={lim.min} max={lim.max} value={s.offsetX} onChange={(e) => offset(e.target.value, 'offsetX')} />
      </SettingRow>
      <SettingRow min="advanced" title={t('crosshair.settings.offsetY')} help={t('crosshair.settings.offsetYHint')} more={t('crosshair.settings.offsetNote', { a: fmt.percent(125), b: fmt.percent(150) })}>
        <input id="xh-oy" className="input xh-num" type="number" aria-label={t('crosshair.settings.offsetY')} min={lim.min} max={lim.max} value={s.offsetY} onChange={(e) => offset(e.target.value, 'offsetY')} />
      </SettingRow>
    </>
  )
}
