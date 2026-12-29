/**
 * App-wide state: data (settings/profiles/games), live status, app info,
 * toasts, and page navigation. Everything comes from the main process.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { audioView, resolveAudioPage, type AudioTab } from '../../shared/audio-hub' // audio
import { requestSearchTab } from './search/tabs' // planc step 4: the Audio view lives in the per-page tab store
import type { AppData } from '../../shared/schemas'
import { plainErrorOrNull, type PlainError } from '../../shared/friendly'
import type { AppInfo, AppStatus } from '../../shared/types'
import { errorMessage, findErrorFix, invoke, on } from './api'
import { currentPress } from './again'
import { fixOf } from '../../shared/error-fixes'
import type { FoundFix } from '../../shared/error-text'
import { useI18n, useT } from './i18n'
import { applyAppearance } from './appearance'
import { revealAnchor } from './search/highlight' // uxfix
import { requestSessionFocus } from './session-nav' // crash
import type { NavPageId, PageId } from '../../shared/nav'

// audio: 'audio' is the page. 'microphone' and 'sounds' are the ids that existed before it: go()/navigate send them to the
// Audio page on the matching tab, so old deep links, tray entries and quick actions keep working. `page` is never one of them.
// The page ids live in the navigation model (src/shared/nav.ts).
export type { PageId } from '../../shared/nav'
export interface Toast {
  id: number
  kind: 'error' | 'ok'
  text: string
  /** For an error: what failed (run's label). Once that works, the error is gone. */
  label?: string
  /** For a failure written in technical words: what happened, what to do, and the original text. */
  plain?: PlainError
  /** What to do about it, and the failed action itself for "Try again". */
  fix?: { found: FoundFix; retry?: () => Promise<unknown> }
}

/** How long an error with steps stays when nobody closes it: long enough to follow them, not for the whole evening. */
const STEPS_MS = 10 * 60_000

const withoutRetry = (list: Toast[]): Toast[] => (list.some((x) => x.fix?.retry) ? list.map((x) => (x.fix ? { ...x, fix: { found: x.fix.found } } : x)) : list)

/** Whether a red notice on the page already shows this error with its steps. They come a moment after its text. */
async function stepsOnPage(raw: string): Promise<boolean> {
  const notices = (): Element[] => [...document.querySelectorAll('.notice.danger')].filter((n) => n.checkVisibility() && n.textContent?.includes(raw))
  if (notices().length === 0) return false
  await new Promise((r) => setTimeout(r, 200))
  return notices().some((n) => n.querySelector('.fix'))
}

interface AppState {
  data: AppData
  status: AppStatus
  info: AppInfo
  page: PageId
  /** Pick the Audio page's view (an old tab id such as "mixer" lands on its view). The chosen view itself is kept in search/tabs.ts. */
  setAudioTab: (tab: AudioTab) => void
  focusGameId: string | null
  go: (page: PageId, gameId?: string) => void
  setData: (d: AppData) => void
  toasts: Toast[]
  dismissToast: (id: number) => void
  /** Run an action; failures become an error toast (and are not hidden). */
  run: <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>
}

const Ctx = createContext<AppState | null>(null)

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside AppProvider')
  return v
}

let toastId = 0

/** planc step 4: one source of truth for the Audio view, the same store the side list (SubNavViews) reads. */
const setAudioTab = (tab: AudioTab): void => requestSearchTab('audio', audioView(tab))

export function AppProvider({ children }: { children: (ready: boolean) => ReactNode }): ReactNode {
  const [data, setData] = useState<AppData | null>(null)
  const [status, setStatus] = useState<AppStatus | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [page, setPage] = useState<PageId>('dashboard')
  const [focusGameId, setFocusGameId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [fatal, setFatal] = useState<string | null>(null)
  const t = useT()
  const { lang } = useI18n()

  const pushToast = useCallback((kind: Toast['kind'], text: string, more: Pick<Toast, 'plain' | 'fix' | 'label'> = {}) => {
    const id = ++toastId
    // The same error again replaces the one on screen instead of stacking up.
    // Of the errors only the newest two stay: they do not leave by themselves, and more would cover the page.
    setToasts((t) => {
      const others = t.filter((x) => x.kind !== kind || x.text !== text).slice(-3)
      const errors = others.filter((x) => x.kind === 'error')
      const kept = kind === 'error' && errors.length > 1 ? others.filter((x) => x.kind !== 'error' || x === errors[errors.length - 1]) : others
      return [...kept, { id, kind, text, ...more }]
    })
    // Nobody reads and follows steps in seconds.
    const steps = more.fix !== undefined && fixOf(more.fix.found.id).steps.length > 0
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), steps ? STEPS_MS : kind === 'error' ? 9000 : 3500)
  }, [])

  // audio: one place to open a page by id. An old Microphone/Sounds id (or "audio:<tab>") lands on the Audio page and its tab.
  const open = useCallback((p: string, gameId?: string) => {
    const alias = resolveAudioPage(p)
    if (alias) {
      setPage(alias.page)
      if (alias.tab) setAudioTab(alias.tab)
    } else {
      setPage(p as PageId)
    }
    setFocusGameId(gameId ?? null)
  }, [])

  useEffect(() => {
    Promise.all([invoke('data:get'), invoke('status:get'), invoke('app:info')]).then(
      ([d, s, i]) => {
        setData(d)
        setStatus(s)
        setInfo(i)
      },
      (err: unknown) => setFatal(errorMessage(err))
    )
    const offs = [
      on('status', setStatus),
      on('data', setData)
    ]
    return () => offs.forEach((off) => off())
  }, [])
  // uxfix: a notification about one element also scrolls to it and highlights it, like the header search
  const reveal = useCallback(
    (p: string, anchor: string) => revealAnchor(anchor, t('ui.notice.anchorMissing', { page: t(`shell.nav.${(resolveAudioPage(p)?.page ?? p) as NavPageId}`) })).catch((err: unknown) => pushToast('error', errorMessage(err))),
    [t, pushToast]
  )
  useEffect(
    () =>
      on('navigate', (n) => {
        open(n.page, n.gameId)
        if (n.sessionId) requestSessionFocus({ sessionId: n.sessionId, incidentId: null, section: null }) // crash: a crash notification opens its session
        if (n.anchor) void reveal(n.page, n.anchor)
      }),
    [open, reveal]
  )
  // uninstall: a Vizor the uninstaller started. Asked for with the first state, because a 'navigate' sent at start would come before this page listens.
  const beforeUninstall = info?.beforeUninstall === true
  useEffect(() => {
    if (!beforeUninstall) return
    open('settings')
    void reveal('settings', 'settings.uninstall')
  }, [beforeUninstall]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (data) applyAppearance(document.documentElement, data.settings, lang)
  }, [data, lang])

  const go = useCallback((p: PageId, gameId?: string) => open(p, gameId), [open])

  // "Try again" shows its result on the page it was pressed on.
  useEffect(() => setToasts(withoutRetry), [page])

  const run = useCallback(
    async <T,>(label: string, action: () => Promise<T>, okText?: string): Promise<T | undefined> => {
      const retry = currentPress()
      try {
        const r = await action()
        setToasts((t) => (t.some((x) => x.label === label) ? t.filter((x) => x.label !== label) : t))
        if (okText) pushToast('ok', okText)
        return r
      } catch (err) {
        const raw = errorMessage(err)
        const plain = plainErrorOrNull(label, raw, t)
        const found = await findErrorFix(raw)
        // A page that shows this error itself (the Bypass page) has the steps there already.
        const onPage = await stepsOnPage(raw)
        pushToast('error', plain ? plain.what : `${label}: ${raw}`, { label, ...(plain ? { plain } : {}), ...(onPage ? {} : { fix: { found, ...(retry ? { retry } : {}) } }) })
        return undefined
      }
    },
    [pushToast, t]
  )

  const value = useMemo<AppState | null>(
    () =>
      data && status && info
        ? {
            data,
            status,
            info,
            page,
            setAudioTab,
            focusGameId,
            go,
            setData,
            toasts,
            dismissToast: (id) => setToasts((t) => t.filter((x) => x.id !== id)),
            run
          }
        : null,
    [data, status, info, page, focusGameId, go, toasts, run]
  )

  if (fatal) {
    return (
      <div role="alert" style={{ padding: 40 }}>
        <h1>{t('common.loadFailed')}</h1>
        <p>{t('errors.fix.fatal')}</p>
        <button type="button" className="btn primary" onClick={() => void invoke('backup:restart')}>
          {t('errors.fix.btn.restart')}
        </button>
        <p className="small muted">{fatal}</p>
      </div>
    )
  }
  if (!value) return children(false)
  return <Ctx.Provider value={value}>{children(true)}</Ctx.Provider>
}

/** Re-render every second (for uptimes and the clock). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
