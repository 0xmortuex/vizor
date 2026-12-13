/**
 * dashwarn: "Start automatically" on the Bypass page. Roblox (on by default) and Discord (off by default)
 * start the bypass while they run and stop it after they closed (only when Vizor started it this way).
 * The start at Windows sign-in stays a separate choice in the Zapret section (Advanced).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { BYPASS_AUTO_DEFAULT_PROFILE, BYPASS_AUTO_LABEL, type BypassAutoState, type BypassAutoTarget } from '../../../../shared/bypass-auto'
import { invoke, on } from '../../api'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Card, Notice, Switch } from '../../components/ui'
import { HelpLine, Rows, SettingRow, StatusChip } from '../../components/ds' // pplay: HelpLine, Rows, SettingRow

function TargetRow({ target, searchId, state, save }: { target: BypassAutoTarget; searchId: string; state: BypassAutoState; save: (patch: { enabled?: boolean; profileId?: string | null }) => void }): ReactNode {
  const { data } = useApp()
  const { t } = useI18n()
  const s = state[target]
  const name = BYPASS_AUTO_LABEL[target]
  const fallback = BYPASS_AUTO_DEFAULT_PROFILE[target]
  const fallbackName = data.bypassProfiles.find((p) => p.id === fallback)?.name ?? null
  const selectId = `dashwarn-profile-${target}`
  const status =
    s.enabled && s.wait !== null
      ? t(`dashwarn.auto.wait.${s.wait}`, { name })
      : s.running
        ? t('dashwarn.auto.isOpen', { name })
        : t('dashwarn.auto.isClosed', { name })
  // pplay: a setting row (the switch on the right, the state under the line) and, in Advanced, the profile as a row
  return (
    <>
      <SettingRow
        searchId={searchId}
        title={t(`dashwarn.auto.${target}.title`)}
        help={t(`dashwarn.auto.${target}.desc`)}
        extra={
          s.enabled ? (
            <p className="small muted" style={{ margin: 0 }} data-testid={`dashwarn-status-${target}`}>
              {status}
            </p>
          ) : undefined
        }
      >
        <Switch label={t(`dashwarn.auto.${target}.title`)} checked={s.enabled} onChange={(enabled) => save({ enabled })} />
      </SettingRow>
      <SettingRow min="advanced" title={t('dashwarn.auto.profile', { name })}>
        <select id={selectId} className="input" aria-label={t('dashwarn.auto.profile', { name })} value={s.profileId ?? ''} onChange={(e) => save({ profileId: e.target.value === '' ? null : e.target.value })}>
          <option value="">{fallbackName ? t('dashwarn.auto.profileDefault', { profile: fallbackName }) : t('dashwarn.auto.profileDefaultMissing', { id: fallback })}</option>
          {data.bypassProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </SettingRow>
    </>
  )
}

export function BypassAutoCard(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const [state, setState] = useState<BypassAutoState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    invoke('bypassauto:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e))
    )
    const off = on('bypassauto:state', (s) => setState((cur) => ({ ...s, atSignIn: cur?.atSignIn ?? s.atSignIn })))
    return () => {
      alive = false
      off()
    }
  }, [])

  const save = (target: BypassAutoTarget) => (patch: { enabled?: boolean; profileId?: string | null }): void => {
    void run(t('dashwarn.auto.saveRun'), async () => {
      const s = await invoke('bypassauto:update', { target, ...patch })
      setState((cur) => ({ ...s, atSignIn: cur?.atSignIn ?? s.atSignIn }))
    })
  }

  return (
    <Card searchId="dashwarn.auto">{/* pplay: the section above carries the title */}
      <div className="stack">
        <div className="muted small">
          <HelpLine text={t('dashwarn.auto.intro')} title={t('dashwarn.auto.title')} />
        </div>
        {error && (
          <Notice tone="danger" title={t('dashwarn.auto.readFailed')}>
            {error}
          </Notice>
        )}
        {state?.loadError && (
          <Notice tone="danger" title={t('dashwarn.auto.brokenTitle')}>
            <p style={{ margin: '0 0 8px' }}>{state.loadError}</p>
            <AsyncButton size="small" onRun={() => run(t('dashwarn.auto.resetRun'), async () => setState(await invoke('bypassauto:resetBroken')))}>
              {t('dashwarn.auto.reset')}
            </AsyncButton>
          </Notice>
        )}
        {state && (
          <>
            {state.activeFor && (
              <Notice tone="ok">
                {state.stopAt
                  ? t('dashwarn.auto.stopsAt', { name: BYPASS_AUTO_LABEL[state.activeFor], time: fmt.time(Date.parse(state.stopAt), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })
                  : t('dashwarn.auto.runningFor', { name: BYPASS_AUTO_LABEL[state.activeFor] })}
              </Notice>
            )}
            <Rows>
              <TargetRow target="roblox" searchId="dashwarn.auto.roblox" state={state} save={save('roblox')} />
              <TargetRow target="discord" searchId="dashwarn.auto.discord" state={state} save={save('discord')} />
              <SettingRow title={t('dashwarn.auto.signIn.title')} help={t('dashwarn.auto.signIn.desc')}>
                <StatusChip tone={state.atSignIn === true ? 'on' : state.atSignIn === false ? 'off' : 'warn'}>
                  {state.atSignIn === true ? t('dashwarn.auto.signIn.on') : state.atSignIn === false ? t('dashwarn.auto.signIn.off') : t('dashwarn.auto.signIn.unknown')}
                </StatusChip>
              </SettingRow>
            </Rows>
          </>
        )}
      </div>
    </Card>
  )
}
