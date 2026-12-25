import { useLevel } from '../levels'
/**
 * The search in the header (it replaces the old Ctrl+K quick find). Always visible; Ctrl+K focuses it.
 * It finds settings (with a "Page › Card" breadcrumb), features, pages and the person's games, grouped in that
 * order. Up/Down move, Enter opens, Esc closes and gives focus back.
 *
 * Choosing a setting opens its page and scrolls to / highlights it. A result tagged Advanced or Debug (above
 * the level in effect) first asks to turn that level on; pages open directly (every page is reachable from
 * here, also the ones Basic leaves out of the sidebar). A typed sentence can still become a plan to confirm
 * (nlcontrol) and a game's "Before you play" forecast opens in place (forecast).
 * Ranking and level rules: src/shared/search.ts. Entries: src/renderer/src/search/.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { FileCog, Gamepad2, LayoutPanelTop, Search, Zap, type LucideIcon } from 'lucide-react'
import { translate, type MessageKey } from '../../../shared/i18n'
import { NAV_PAGES, type NavPageId } from '../../../shared/nav'
import { flattenResults, keywordList, searchChoice, searchResults, searchTag, type SearchItem, type SearchKind } from '../../../shared/search'
import type { DetailLevel } from '../../../shared/levels'
import { invoke } from '../api'
import { useI18n } from '../i18n'
import { useApp } from '../state'
import { registeredSearch, revealAnchor, type SearchContext } from '../search'
import { requestSearchTab } from '../search/tabs'
import { NlPanel, type NlView } from './NlPanel' // nlcontrol
import { ForecastFor } from './ForecastPanel' // forecast
import { showWizard } from './wizard-events'
import { LevelTag } from './ds'
import './search.css'

/** Other parts of the app focus the search with this (the old quick-find event name keeps working). */
export const SHOW_SEARCH_EVENT = 'vizor:show-palette'

export function focusSearch(): void {
  window.dispatchEvent(new Event(SHOW_SEARCH_EVENT))
}

interface Row extends SearchItem {
  act: () => void
  /** Stays open and shows something in the panel (forecast, sentence). */
  keepOpen?: boolean
}

const KIND_ICON: Record<SearchKind, LucideIcon> = { setting: FileCog, feature: Zap, page: LayoutPanelTop, game: Gamepad2 }

export function SearchBar(): ReactNode {
  const { go, run, data, status, setAudioTab } = useApp()
  const { t, lang } = useI18n()
  const lv = useLevel()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const [offer, setOffer] = useState<{ row: Row; level: DetailLevel } | null>(null)
  const [nl, setNl] = useState<NlView | null>(null) // nlcontrol
  const [nlBusy, setNlBusy] = useState(false)
  const [fcGame, setFcGame] = useState<string | null>(null) // forecast
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  /** An i18n key in the active language, untyped (registry keys carry no parameters). */
  const tx = useCallback((key: MessageKey): string => translate(lang, key), [lang])
  /** Search words in the active language and in English. */
  const words = useCallback(
    (key: MessageKey): string[] => (lang === 'en' ? keywordList(tx(key)) : [...keywordList(tx(key)), ...keywordList(translate('en', key))]),
    [lang, tx]
  )
  const english = useCallback((key: MessageKey): string[] => (lang === 'en' ? [] : [translate('en', key)]), [lang])

  const resetPanel = (): void => {
    setOffer(null)
    setNl(null)
    setFcGame(null)
  }

  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    setOffer(null)
    if (refocus) {
      const back = returnTo.current
      if (back && back !== input.current && document.contains(back)) back.focus()
      else input.current?.blur()
    }
  }, [])

  // Ctrl+K (and the old quick-find event) focuses the search.
  useEffect(() => {
    const focus = (): void => {
      const active = document.activeElement as HTMLElement | null
      if (active !== input.current) returnTo.current = active
      input.current?.focus()
      input.current?.select()
      setOpen(true)
    }
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focus()
      }
    }
    window.addEventListener(SHOW_SEARCH_EVENT, focus)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(SHOW_SEARCH_EVENT, focus)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // A click outside closes the panel.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) close(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, close])

  const ctx: SearchContext = useMemo(
    () => ({ invoke, go: (p: NavPageId, gameId?: string) => go(p, gameId), run, t: tx, raiseTo: lv.raiseTo, openWizard: showWizard }),
    [go, run, tx, lv.raiseTo]
  )

  const rows = useMemo<Row[]>(() => {
    const pageName = (p: NavPageId): string => t(`shell.nav.${p}`)
    const fromRegistry: Row[] = registeredSearch()
      .filter((d) => d.kind !== 'feature' || !d.when || d.when({ level: lv.level, debugOn: lv.debugOn, uiLevel: lv.uiLevel }))
      .map((d) => {
        const title = tx(d.title)
        const base = {
          id: `${d.kind}:${d.id}`,
          kind: d.kind,
          title,
          where: [pageName(d.page), ...d.crumbs.map(tx)].join(' › '),
          keywords: [...words(d.keywords), ...english(d.title)],
          min: d.min
        }
        if (d.kind === 'feature') return { ...base, act: () => void d.action(ctx) }
        return {
          ...base,
          act: () => {
            if (d.audioTab) setAudioTab(d.audioTab)
            if (d.tab) requestSearchTab(d.page, d.tab)
            go(d.page)
            if (d.anchor) {
              const anchor = d.anchor
              void run(t('ui.search.showRun'), () => revealAnchor(anchor, t('ui.search.anchorMissing', { title, page: pageName(d.page) })))
            }
          }
        }
      })
    const pages: Row[] = NAV_PAGES.map((p) => ({
      id: `page:${p.id}`,
      kind: 'page',
      title: pageName(p.id),
      where: t(`ui.search.page.${p.id}`),
      keywords: [...words(`palette.keywords.${p.id}`), ...english(`shell.nav.${p.id}`)],
      min: p.min,
      act: () => go(p.id)
    }))
    const running = new Set(status.runningGames.map((g) => g.gameId))
    const games: Row[] = data.games.map((g) => ({
      id: `game:${g.id}`,
      kind: 'game',
      title: g.name,
      where: running.has(g.id) ? t('ui.search.gameRunning') : t('ui.search.gameWhere'),
      keywords: [g.exe],
      min: 'basic',
      act: () => go('games', g.id)
    }))
    // forecast: begin (what could go wrong before this game starts; shown in the panel, nothing is run)
    const forecasts: Row[] = data.games.map((g) => ({
      id: `fc:${g.id}`,
      kind: 'feature',
      title: t('ui.search.forecast', { game: g.name }),
      where: t('shell.nav.games'),
      keywords: [...words('ui.kw.forecast'), g.name],
      min: 'basic',
      keepOpen: true,
      act: () => setFcGame(g.id)
    }))
    // forecast: end
    return [...fromRegistry, ...pages, ...games, ...forecasts]
  }, [t, tx, words, english, lv.level, lv.debugOn, lv.uiLevel, ctx, data.games, status.runningGames, go, run, setAudioTab])

  // nlcontrol: begin (a typed sentence becomes a plan to confirm; nothing runs from here)
  const askNl = (text: string): void => {
    setNlBusy(true)
    invoke('nl:interpret', text)
      .then((result) => setNl({ kind: 'result', result }))
      .catch((err: unknown) => setNl({ kind: 'error', message: err instanceof Error ? err.message : String(err) }))
      .finally(() => setNlBusy(false))
  }
  // nlcontrol: end

  const groups = useMemo(() => {
    const g = searchResults(rows, query, lv.level)
    const text = query.trim()
    const n = text.split(/\s+/).filter(Boolean).length
    if (n < 2 || text.length > 300) return g
    // The exact name of a result ("Report a problem") is not a sentence: Enter must open it.
    if (g.some((x) => x.items.some((r) => r.title.toLowerCase() === text.toLowerCase()))) return g
    const sentence: Row = { id: 'nl:sentence', kind: 'feature', title: t('ui.search.sentence', { text }), where: '', keywords: [], min: 'basic', keepOpen: true, act: () => askNl(text) }
    const features = g.find((x) => x.kind === 'feature')
    const first = n >= 3 || g.length === 0
    if (features) {
      features.items = first ? [sentence, ...features.items] : [...features.items, sentence]
      return g
    }
    return [{ kind: 'feature' as const, items: [sentence] }, ...g]
  }, [rows, query, lv.level, t])
  const flat = flattenResults(groups) as Row[]
  const safeIndex = Math.min(index, Math.max(0, flat.length - 1))
  const active = flat[safeIndex]

  const choose = (row: Row | undefined): void => {
    if (!row) return
    const choice = searchChoice(row, lv.level)
    if (choice.kind === 'offer-level') {
      setOffer({ row, level: choice.level })
      return
    }
    if (row.keepOpen) {
      row.act()
      return
    }
    close(false)
    setQuery('')
    input.current?.blur()
    row.act()
  }

  const acceptOffer = (): void => {
    if (!offer) return
    const { row, level } = offer
    setOffer(null)
    void lv.raiseTo(level).then(() => {
      close(false)
      setQuery('')
      row.act()
    })
  }

  const showPanel = open
  let n = -1
  return (
    <div className="search" ref={box}>
      <label className="search-field">
        <Search size={16} aria-hidden="true" />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && active && !offer && fcGame === null && nl === null ? `${listId}-${active.id}` : undefined}
          aria-label={t('ui.search.label')}
          placeholder={t('ui.search.placeholder')}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            resetPanel()
            setQuery(e.target.value)
            setIndex(0)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              if (offer) setOffer(null)
              else if (fcGame !== null || nl !== null) resetPanel()
              else {
                setQuery('')
                close(true)
              }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setOpen(true)
              setIndex(Math.min(flat.length - 1, safeIndex + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex(Math.max(0, safeIndex - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (offer) acceptOffer()
              else choose(active)
            } else if (e.key === 'Tab' && !offer) {
              close(false)
            }
          }}
        />
        <kbd className="search-kbd" aria-hidden="true">
          {t('ui.search.shortcut')}
        </kbd>
      </label>
      {showPanel && (
        <div className="search-panel" role="region" aria-label={t('ui.search.results')}>
          {offer ? (
            <div className="search-offer" role="alertdialog" aria-label={t('ui.search.offerYes')}>
              <p>{t('ui.search.offer', { title: offer.row.title, level: t(`ui.level.${offer.level}`) })}</p>
              <div className="btn-row">
                <button type="button" className="btn primary" autoFocus onClick={acceptOffer}>
                  {t('ui.search.offerYes')}
                </button>
                <button type="button" className="btn ghost" onClick={() => setOffer(null)}>
                  {t('ui.search.offerNo')}
                </button>
              </div>
            </div>
          ) : fcGame !== null ? (
            <ForecastFor gameId={fcGame} onNavigate={() => close(false)} />
          ) : nl !== null ? (
            <NlPanel view={nl} onView={setNl} onAsk={askNl} />
          ) : nlBusy ? (
            <div className="search-empty" role="status">
              {t('palette.reading')}
            </div>
          ) : flat.length === 0 ? (
            <div className="search-empty" role="status">
              {t('ui.search.empty', { query })}
            </div>
          ) : (
            <div role="listbox" id={listId} aria-label={t('ui.search.results')} className="search-list">
              {groups.map((g) => (
                <div key={g.kind} role="group" aria-labelledby={`${listId}-g-${g.kind}`}>
                  <div className="search-group" id={`${listId}-g-${g.kind}`} role="presentation">
                    {t(`ui.search.group.${g.kind}`)}
                  </div>
                  {(g.items as Row[]).map((r) => {
                    n += 1
                    const i = n
                    const Icon = KIND_ICON[r.kind]
                    const tag = searchTag(r, lv.level)
                    return (
                      <div
                        key={r.id}
                        id={`${listId}-${r.id}`}
                        role="option"
                        aria-selected={i === safeIndex}
                        className="search-row"
                        onMouseEnter={() => setIndex(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(r)}
                      >
                        <span className="search-icon" aria-hidden="true">
                          <Icon size={16} />
                        </span>
                        <span className="search-text">
                          <span className="search-title">{r.title}</span>
                          {r.where && <span className="search-where">{r.where}</span>}
                        </span>
                        {tag && <LevelTag level={tag} />}
                        <span className="search-verb">{t(`ui.search.verb.${r.kind}`)}</span>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
          <div className="search-foot" aria-hidden="true">
            <span>{t('ui.search.hintMove')}</span>
            <span>{t('ui.search.hintOpen')}</span>
            <span>{t('ui.search.hintClose')}</span>
            <span className="search-note">{t(`ui.search.note.${lv.level}`)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
