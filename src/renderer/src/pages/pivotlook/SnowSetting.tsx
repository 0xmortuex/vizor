/**
 * pivotlook: Settings › Theme and look › Snow. Auto (light snow with a winter theme), Off, Light, Medium or
 * Heavy. Says why the snow is paused when it would fall but cannot (reduced motion, a game running).
 */
import type { ReactNode } from 'react'
import { effectiveSnowDensity, SNOW_SETTINGS } from '../../../../shared/snow'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { Segmented } from '../../components/ui'
import { SettingRow } from '../../components/ds'
import { splitHelp } from '../../../../shared/layout' // layout: the text diet
import { useSnowPause } from '../../snow/SnowLayer'

export function SnowSetting(): ReactNode {
  const { data, run } = useApp()
  const t = useT()
  const s = data.settings
  const pause = useSnowPause()
  const density = effectiveSnowDensity(s.snow, s.theme)
  const note = pause === 'reduced-motion' ? t('pivotlook.snow.pausedMotion') : pause === 'game' ? t('pivotlook.snow.pausedGame') : null
  return (
    <SettingRow
      title={t('pivotlook.snow.title')}
      searchId="pivotlook.snow"
      desc={
        <>
          {splitHelp(t('pivotlook.snow.desc')).line}
          {note && (
            <>
              {' '}
              <strong>{note}</strong>
            </>
          )}
        </>
      }
      more={
        <>
          {splitHelp(t('pivotlook.snow.desc')).more}
          {(s.snow ?? 'auto') === 'auto' && <> {t(density === 'off' ? 'pivotlook.snow.autoOff' : 'pivotlook.snow.autoOn')}</>}
        </>
      }
    >
      <Segmented
        label={t('pivotlook.snow.title')}
        value={s.snow ?? 'auto'}
        onChange={(snow) => void run(t('pivotlook.snow.title'), () => invoke('settings:update', { snow }))}
        options={SNOW_SETTINGS.map((value) => ({ value, label: t(`pivotlook.snow.${value}`) }))}
      />
    </SettingRow>
  )
}
