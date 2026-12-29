/**
 * What to do about an error, under the error itself: the steps, and buttons that do them (src/shared/error-fixes.ts).
 * Error toasts and red notices (ui.tsx) show it by themselves; a page never has to ask for it.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { AREA_PLACES, fixOf, type FixAction, type FixId, type FixPlace } from '../../../shared/error-fixes'
import type { FoundFix } from '../../../shared/error-text'
import { releasesUrl } from '../../../shared/updates'
import { findErrorFix, invoke, restoreBoost } from '../api'
import { useT } from '../i18n'
import { useLevel } from '../levels'
import { revealAnchor } from '../search/highlight'
import { requestSearchTab } from '../search/tabs'
import { useApp } from '../state'
import { AsyncButton } from './ui'

/** These only open or start something and the steps go on after it, so the error stays on screen. */
const GOES_ON: readonly FixAction[] = ['getZapret', 'getOllama', 'openReleases', 'checkUpdates']
/** A damaged file of Vizor is set aside. */
const RESETS: readonly FixAction[] = ['resetScreenGuard', 'resetMixer', 'resetNl']
/** These touch nothing but Vizor's own files, so they also work in safe mode. */
const IN_SAFE_MODE: readonly FixAction[] = ['refresh', ...RESETS]
/** A notice with one of these is often a page that could not read something: reading it again is the "Try again" there. */
const READ_AGAIN: readonly FixId[] = ['wrap', 'windows', 'timeout', 'access', 'missing', 'fileBusy', 'processList']
/** No fix of its own, only general steps. */
const GENERAL: readonly FixId[] = ['wrap', 'own']
/** What a notice's own button already does, or steps too general to add to it. */
const HAS_BUTTON: readonly FixId[] = [...GENERAL, 'windows', 'startFresh']

/** `retry` and `onUsed` (close it) belong to a toast, `refresh` to a notice without a button of its own. */
export function FixSteps({ found, retry, onUsed, refresh }: { found: FoundFix; retry?: () => Promise<unknown>; onUsed?: () => void; refresh?: boolean }): ReactNode {
  const { run, go, page, focusGameId, status, data, info } = useApp()
  const lv = useLevel()
  const t = useT()
  const [used, setUsed] = useState(false)
  const fix = fixOf(found.id)
  if (fix.steps.length === 0 || used) return null

  const profile = data.bypassProfiles.find((p) => p.id === status.bypass.profileId) ?? data.bypassProfiles[0]
  const actions: Record<FixAction, () => Promise<unknown>> = {
    helperInstall: () => invoke('helper:install'),
    helperConnect: () => invoke('helper:connect'),
    // The Bypass page shows the progress, and then the list of files to confirm.
    getZapret: async () => {
      go('bypass')
      await invoke('deps:download', 'zapret')
    },
    bypassStart: async () => profile && invoke('bypass:start', profile.id),
    bypassStop: () => invoke('bypass:stop'),
    micStart: () => invoke('mic:start'),
    micStop: () => invoke('mic:stop'),
    changerStart: () => invoke('voicefx:start'),
    changerStop: () => invoke('voicefx:stop'),
    speakStop: () => invoke('voicefx:stopSpeaking'),
    boostRestore: restoreBoost,
    checkUpdates: async () => {
      requestSearchTab('settings', 'updates')
      go('settings')
      await invoke('updates:check')
    },
    openReleases: async () => void window.open(releasesUrl, '_blank'),
    getOllama: () => invoke('deps:open', 'ollama', 'page'),
    resetScreenGuard: () => invoke('pivottools:resetBroken'),
    resetMixer: () => invoke('mixer:resetBroken'),
    resetNl: () => invoke('nl:resetBroken'),
    builtInMicEngine: () => invoke('mic:saveApp', { enginePath: null }),
    // Draw the page again, so it reads its lists again.
    refresh: async () => {
      go(page === 'dashboard' ? 'settings' : 'dashboard')
      setTimeout(() => go(page, focusGameId ?? undefined), 0)
    },
    restart: () => invoke('backup:restart')
  }
  const act = async (action: FixAction): Promise<void> => {
    const reset = RESETS.includes(action)
    const done = await run(
      t(`errors.fix.btn.${action}`),
      async () => {
        await actions[action]()
        return true
      },
      reset ? t('errors.fix.done') : undefined
    )
    if (!done) return
    // The text of a notice may stay on screen; its button has nothing left to do.
    if (reset) setUsed(true)
    if (retry && fix.resume) await retry()
    if (!GOES_ON.includes(action)) onUsed?.()
  }

  const place: FixPlace | undefined = fix.open === 'own' ? (found.area === null ? undefined : AREA_PLACES[found.area]) : fix.open
  // On the page already, with nothing more exact to show: a button would do nothing.
  const showPlace = place !== undefined && (place.page !== page || place.tab !== undefined || place.anchor !== undefined)
  const openPlace = async (p: FixPlace): Promise<void> => {
    const pageName = t(`shell.nav.${p.page}`)
    await run(t('errors.fix.btn.open', { page: pageName }), async () => {
      if (p.level && !lv.allows(p.level)) await lv.raiseTo(p.level)
      if (p.tab) requestSearchTab(p.page, p.tab)
      go(p.page)
      if (p.anchor) await revealAnchor(p.anchor, t('ui.notice.anchorMissing', { page: pageName }))
    })
  }

  return (
    <div className="fix">
      {fix.steps.length === 1 ? (
        fix.steps.map((s) => <p key={s}>{t(s)}</p>)
      ) : (
        <ol>
          {fix.steps.map((s) => (
            <li key={s}>{t(s)}</li>
          ))}
        </ol>
      )}
      <div className="btn-row">
        {fix.retry && retry && (
          <AsyncButton
            size="small"
            variant="primary"
            onRun={async () => {
              await retry()
              onUsed?.()
            }}
          >
            {t('errors.fix.btn.retry')}
          </AsyncButton>
        )}
        {fix.action && (
          <AsyncButton size="small" variant={fix.retry && retry ? 'default' : 'primary'} disabled={info.safeMode && !IN_SAFE_MODE.includes(fix.action)} onRun={() => act(fix.action as FixAction)}>
            {t(`errors.fix.btn.${fix.action}`)}
          </AsyncButton>
        )}
        {refresh && READ_AGAIN.includes(found.id) && (
          <AsyncButton size="small" onRun={() => act('refresh')}>
            {t('errors.fix.btn.refresh')}
          </AsyncButton>
        )}
        {showPlace && (
          <AsyncButton size="small" onRun={() => openPlace(place)}>
            {place.name ? t(`errors.fix.btn.${place.name}`) : t('errors.fix.btn.open', { page: t(`shell.nav.${place.page}`) })}
          </AsyncButton>
        )}
      </div>
    </div>
  )
}

/**
 * The fix for a text on screen. `only`: 'known' = when the error has a fix of its own (a yellow notice may be no error
 * at all); 'extra' = when it also adds something to the button that is there already; 'ours' = when the text holds an
 * error of Vizor (a notification may also tell about a crash of a game).
 */
export function ErrorFix({ text, only }: { text: string; only?: 'known' | 'extra' | 'ours' }): ReactNode {
  const [found, setFound] = useState<FoundFix | null>(null)
  useEffect(() => {
    let live = true
    void findErrorFix(text).then((f) => {
      if (live) setFound(f)
    })
    return () => {
      live = false
    }
  }, [text])
  if (!found) return null
  // Nothing recognised: findErrorFix then gives general steps without an area.
  if (only === 'ours' ? found.id === 'wrap' && found.area === null : only && (only === 'known' ? GENERAL : HAS_BUTTON).includes(found.id)) return null
  return <FixSteps found={found} refresh={only === undefined || only === 'known'} />
}
