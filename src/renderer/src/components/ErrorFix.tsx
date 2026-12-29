/**
 * What to do about an error, under the error itself: the steps, and buttons that do them (src/shared/error-fixes.ts).
 * Error toasts and red notices (ui.tsx) show it by themselves; a page never has to ask for it.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { AREA_PLACES, fixOf, type FixAction, type FixPlace } from '../../../shared/error-fixes'
import type { FoundFix } from '../../../shared/error-text'
import { releasesUrl } from '../../../shared/updates'
import { findErrorFix, invoke, restoreBoost } from '../api'
import { useT } from '../i18n'
import { useLevel } from '../levels'
import { revealAnchor } from '../search/highlight'
import { requestSearchTab } from '../search/tabs'
import { useApp } from '../state'
import { AsyncButton } from './ui'

/** After these the thing that failed can work, so it is done again at once when the error knows what that was. */
const THEN_AGAIN: readonly FixAction[] = ['helperInstall', 'helperConnect', 'bypassStop', 'micStop', 'changerStop', 'speakStop', 'boostRestore']

export function FixSteps({ found, retry, onUsed }: { found: FoundFix; retry?: () => Promise<unknown>; onUsed?: () => void }): ReactNode {
  const { run, go, page, focusGameId, status, data, info } = useApp()
  const lv = useLevel()
  const t = useT()
  const fix = fixOf(found.id)
  if (fix.steps.length === 0) return null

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
    // Draw the page again, so it reads its lists again.
    refresh: async () => {
      go(page === 'dashboard' ? 'settings' : 'dashboard')
      setTimeout(() => go(page, focusGameId ?? undefined), 0)
    },
    restart: () => invoke('backup:restart')
  }
  const act = async (action: FixAction): Promise<void> => {
    const done = await run(t(`errors.fix.btn.${action}`), async () => {
      await actions[action]()
      return true
    })
    if (!done) return
    onUsed?.()
    if (retry && THEN_AGAIN.includes(action)) await retry()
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
      onUsed?.()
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
        {fix.action && (
          <AsyncButton size="small" variant="primary" disabled={info.safeMode && fix.action !== 'refresh'} onRun={() => act(fix.action as FixAction)}>
            {t(`errors.fix.btn.${fix.action}`)}
          </AsyncButton>
        )}
        {fix.retry && retry && (
          <AsyncButton
            size="small"
            variant={fix.action ? 'default' : 'primary'}
            onRun={async () => {
              onUsed?.()
              await retry()
            }}
          >
            {t('errors.fix.btn.retry')}
          </AsyncButton>
        )}
        {/* A notice does not know what failed; most of them are a page that could not read something. */}
        {fix.retry && !retry && (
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

/** The fix for a text on screen. `sure`: only when the error is known and has a fix of its own (for a yellow notice, which may be no error at all). */
export function ErrorFix({ text, sure }: { text: string; sure: boolean }): ReactNode {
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
  if (!found || (sure && (found.id === 'wrap' || found.id === 'own'))) return null
  return <FixSteps found={found} />
}
