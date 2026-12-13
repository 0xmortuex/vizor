/**
 * obs: the OBS part of a game's profile ("When I play this game", Advanced): what OBS does when the game
 * starts, and the scene while it runs. Saved with the rest of the profile (profiles:set); the profile engine
 * applies it at game start and, when the game closes, stops only what Vizor started and restores the scene.
 */
import type { ReactNode } from 'react'
import { requestSearchTab } from '../../search/tabs' // layout
import { obsChoiceIsEmpty, type ObsStartAction, type ProfileObs } from '../../../../shared/obs'
import type { ProfileSettings } from '../../../../shared/profiles'
import { invoke } from '../../api'
import { Video } from 'lucide-react'
import { Button } from '../../components/ui'
import { SettingRow } from '../../components/ds' // planc: rows
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { useObs } from './use-obs'
import './obs.css'

const KEEP = ''

export function ObsGameFields({ profile, disabled, idOf, save }: { profile: ProfileSettings; disabled: boolean; idOf: (what: string) => string; save: (patch: Partial<ProfileSettings>) => Promise<void> }): ReactNode {
  const { t } = useI18n()
  const { run, go } = useApp()
  const { state, set } = useObs()
  const current = profile.obs ?? null
  const scenes = state?.scenes ?? []
  const connected = state?.conn === 'connected'
  const choose = (next: ProfileObs): void => void save({ obs: obsChoiceIsEmpty(next) ? null : next })
  // "Don't change" and "nothing" are the same for the start: the scene alone can still be chosen.
  const startValue = current === null || current.start === 'none' ? KEEP : current.start
  const sceneMissing = current?.scene != null && !scenes.includes(current.scene)
  return (
    <>
      {/* planc: two rows of "When I play this game" (in its fold, Advanced) */}
      <SettingRow min="advanced" icon={Video} tint="play" title={t('obs.profile.start')} searchId="games.profile.obs">
        <select
          id={idOf('obsstart')}
          className="input"
          aria-label={t('obs.profile.start')}
          value={startValue}
          disabled={disabled}
          onChange={(e) => choose({ start: e.target.value === KEEP ? 'none' : (e.target.value as ObsStartAction), scene: current?.scene ?? null })}
        >
          <option value={KEEP}>{t('obs.profile.keep')}</option>
          <option value="record">{t('obs.profile.startRecord')}</option>
          <option value="replay">{t('obs.profile.startReplay')}</option>
        </select>
      </SettingRow>
      <SettingRow min="advanced" icon={Video} tint="play" title={t('obs.profile.scene')} help={connected ? t('obs.profile.hint') : t('obs.profile.notConnected')}>
        <div className="obs-scene">
          <select
            id={idOf('obsscene')}
            className="input"
            aria-label={t('obs.profile.scene')}
            value={current?.scene ?? KEEP}
            disabled={disabled || (!connected && current?.scene == null)}
            onChange={(e) => choose({ start: current?.start ?? 'none', scene: e.target.value === KEEP ? null : e.target.value })}
          >
            <option value={KEEP}>{t('obs.profile.sceneKeep')}</option>
            {scenes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            {sceneMissing && current?.scene != null && <option value={current.scene}>{t('obs.profile.sceneMissing', { scene: current.scene })}</option>}
          </select>
          {connected ? (
            <Button
              size="small"
              variant="ghost"
              onClick={() =>
                void run(t('obs.profile.loadScenesRun'), () => invoke('obs:scenes')).then((r) => {
                  if (r) set(r)
                })
              }
            >
              {t('obs.profile.loadScenes')}
            </Button>
          ) : (
            <Button
              size="small"
              variant="ghost"
              onClick={() => {
                requestSearchTab('settings', 'connections') // layout: OBS is in Settings › Integrations
                go('settings')
              }}
            >
              {t('obs.profile.openSettings')}
            </Button>
          )}
        </div>
      </SettingRow>
    </>
  )
}
