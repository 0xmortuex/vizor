/**
 * dashwarn: "Start automatically" on the Bypass page. One switch (on by default) starts the bypass when Roblox
 * or Discord opens and stops it after both have closed (only when Vizor started it this way), with one profile:
 * the default "Roblox + Discord". The line under it says how much of Roblox's and Discord's sites that
 * profile's site list covers. The start at Windows sign-in stays a separate choice in the Zapret section (Advanced).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { BYPASS_AUTO_DEFAULT_PROFILE, BYPASS_AUTO_LABEL, type BypassAutoState, type BypassAutoTarget } from '../../../../shared/bypass-auto'
import { DEFAULT_BYPASS_PROFILE_NAME } from '../../../../shared/zapret'
import type { Translate } from '../../../../shared/i18n'
import { invoke, on } from '../../api'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Notice, Switch } from '../../components/ui'
import { HelpLine, Rows, SettingRow, StatusChip } from '../../components/ds' // pplay: HelpLine, Rows, SettingRow
import { mergeCoverage } from '../bypass-extra/logic'

/** The open ones, Roblox first. */
const openOnes = (s: BypassAutoState): BypassAutoTarget[] => (['roblox', 'discord'] as const).filter((x) => s.running[x])

function openText(s: BypassAutoState, t: Translate): string {
  const open = openOnes(s)
  if (open.length === 2) return t('dashwarn.auto.bothOpen')
  return open[0] ? t('dashwarn.auto.isOpen', { name: BYPASS_AUTO_LABEL[open[0]] }) : t('dashwarn.auto.isClosed')
}

/** "Site list: Roblox 2/2 · Discord 5/5 covered" for the profile the auto start runs; nothing before Zapret is imported. */
function SiteCoverage({ profileId }: { profileId: string }): ReactNode {
  const { t } = useI18n()
  const [line, setLine] = useState<{ text: string; missing: string[] } | null>(null)

  useEffect(() => {
    let alive = true
    const read = async (): Promise<{ text: string; missing: string[] } | null> => {
      const o = await invoke('zapret:hostlists')
      if (!o.available) return null
      const files = o.profiles.find((p) => p.profileId === profileId)?.files ?? []
      if (files.length === 0) return { text: t('dashwarn.auto.sitesNone'), missing: [] }
      const c = mergeCoverage(await Promise.all(files.map((f) => invoke('zapret:hostlistView', f))))
      const have = (l: typeof c.roblox): number => l.filter((x) => x.present).length
      return {
        text: t('dashwarn.auto.sites', { roblox: have(c.roblox), robloxAll: c.roblox.length, discord: have(c.discord), discordAll: c.discord.length }),
        missing: [...c.roblox, ...c.discord].filter((x) => !x.present).map((x) => x.host)
      }
    }
    read().then(
      (l) => alive && setLine(l),
      (e: unknown) => alive && setLine({ text: t('dashwarn.auto.sitesFailed', { error: e instanceof Error ? e.message : String(e) }), missing: [] })
    )
    return () => {
      alive = false
    }
  }, [profileId, t])

  if (!line) return null
  return (
    <p className="small muted" style={{ margin: 0 }} data-testid="dashwarn-sites">
      {line.text}
      {line.missing.length > 0 && <> {t('dashwarn.auto.sitesMissing', { hosts: line.missing.join(', ') })}</>}
    </p>
  )
}

export function BypassAutoCard(): ReactNode {
  const { data, run } = useApp()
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

  const save = (patch: { enabled?: boolean; profileId?: string | null }): void => {
    void run(t('dashwarn.auto.saveRun'), async () => {
      const s = await invoke('bypassauto:update', patch)
      setState((cur) => ({ ...s, atSignIn: cur?.atSignIn ?? s.atSignIn }))
    })
  }

  const hasDefault = data.bypassProfiles.some((p) => p.id === BYPASS_AUTO_DEFAULT_PROFILE)
  const running = (s: BypassAutoState, active: BypassAutoTarget): string => {
    if (s.stopAt) return t('dashwarn.auto.stopsAt', { time: fmt.time(Date.parse(s.stopAt), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })
    const open = openOnes(s)
    if (open.length === 2) return t('dashwarn.auto.runningForBoth')
    return t('dashwarn.auto.runningFor', { name: BYPASS_AUTO_LABEL[open[0] ?? active] })
  }

  return (
    // plan C: no Card frame (Rows draws its own); this div keeps the search / notice anchor. The section above carries the title.
    <div className="stack" data-search-id="dashwarn.auto">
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
          {state.activeFor && <Notice tone="ok">{running(state, state.activeFor)}</Notice>}
          <Rows>
            {/* pplay: a setting row (the switch on the right, the state and the site list under the line) and, in Advanced, the profile as a row */}
            <SettingRow
              searchId="dashwarn.auto.both"
              title={t('dashwarn.auto.both.title')}
              help={t('dashwarn.auto.both.desc')}
              extra={
                state.enabled ? (
                  <div className="stack tight">
                    <p className="small muted" style={{ margin: 0 }} data-testid="dashwarn-status">
                      {state.wait !== null ? t(`dashwarn.auto.wait.${state.wait}`, { profile: state.profileId ?? DEFAULT_BYPASS_PROFILE_NAME }) : openText(state, t)}
                    </p>
                    {state.effectiveProfileId && <SiteCoverage profileId={state.effectiveProfileId} />}
                  </div>
                ) : undefined
              }
            >
              <Switch label={t('dashwarn.auto.both.title')} checked={state.enabled} onChange={(enabled) => save({ enabled })} />
            </SettingRow>
            <SettingRow min="advanced" title={t('dashwarn.auto.profile')}>
              <select id="dashwarn-profile" className="input" aria-label={t('dashwarn.auto.profile')} value={state.profileId ?? ''} onChange={(e) => save({ profileId: e.target.value === '' ? null : e.target.value })}>
                <option value="">{t(hasDefault ? 'dashwarn.auto.profileDefault' : 'dashwarn.auto.profileDefaultMissing', { profile: DEFAULT_BYPASS_PROFILE_NAME })}</option>
                {data.bypassProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </SettingRow>
            <SettingRow title={t('dashwarn.auto.signIn.title')} help={t('dashwarn.auto.signIn.desc')}>
              <StatusChip tone={state.atSignIn === true ? 'on' : state.atSignIn === false ? 'off' : 'warn'}>
                {state.atSignIn === true ? t('dashwarn.auto.signIn.on') : state.atSignIn === 'blocked' ? t('dashwarn.auto.signIn.blocked') : state.atSignIn === false ? t('dashwarn.auto.signIn.off') : t('dashwarn.auto.signIn.unknown')}
              </StatusChip>
            </SettingRow>
          </Rows>
        </>
      )}
    </div>
  )
}
