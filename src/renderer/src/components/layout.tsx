/**
 * layout: the page layout system (docs/DESIGN.md "Page layout"), built from the Game boost page's look: a
 * page header, an optional hero card, uppercase sections with a one-line subtitle, a card grid with fixed
 * column counts, row lists with every control in one right-hand column, a "More" disclosure for long help,
 * and a sub-navigation for pages with several groups (Settings).
 *
 * Every component that takes `min` renders nothing below that detail level; `searchId` becomes the
 * `data-search-id` a search result scrolls to. Theme variables only (layout.css).
 * Re-exported from components/ds.tsx: import everything from '../components/ds'.
 */
import { createContext, useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronRight, SlidersHorizontal, type LucideIcon } from 'lucide-react'
import type { DetailLevel } from '../../../shared/levels'
import type { NavPageId } from '../../../shared/nav'
import { foldSummary, REVEAL_VIEW_ATTR, REVEAL_VIEW_EVENT, shownView, splitHelp, viewAfterKey, visibleViews, type FoldTone } from '../../../shared/layout'
import { useT } from '../i18n'
import { useLevel } from '../levels'
import { useSearchTab } from '../search/tabs'
import './layout.css'

interface Marked {
  /** The detail level needed to show it. Absent: Basic. */
  min?: DetailLevel
  /** `data-search-id` for the search to scroll to. */
  searchId?: string
}

/** The page frame: the width, the spacing and the container the grids measure. */
export function Page({ children, className }: { children: ReactNode; className?: string }): ReactNode {
  return <div className={`page lyt-page ${className ?? ''}`}>{children}</div>
}

/** One step of a breadcrumb trail. The last step is the page itself; a step with `onClick` opens its page. */
export interface Crumb {
  label: string
  onClick?: () => void
}

/** "Games › Roblox": where the page sits, above its title. */
function Crumbs({ crumbs }: { crumbs: readonly Crumb[] }): ReactNode {
  const t = useT()
  return (
    <nav className="lyt-crumbs" aria-label={t('layout.crumbs.label')}>
      <ol>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          return (
            <li key={i}>
              {last ? (
                <span aria-current="page">{c.label}</span>
              ) : c.onClick ? (
                <button type="button" onClick={c.onClick}>
                  {c.label}
                </button>
              ) : (
                <span>{c.label}</span>
              )}
              {!last && <ChevronRight size={14} aria-hidden="true" />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** The page title, one short line saying what the page is for, and optional actions on the right. `crumbs`: where the page sits (more than one step). */
export function PageHeader({ title, description, actions, crumbs }: { title: string; description?: ReactNode; actions?: ReactNode; crumbs?: readonly Crumb[] }): ReactNode {
  return (
    <header className="page-head lyt-head">
      <div className="lyt-head-text">
        {crumbs && crumbs.length > 1 && <Crumbs crumbs={crumbs} />}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="btn-row">{actions}</div>}
    </header>
  )
}

export type HeroTone = 'accent' | 'ok' | 'warn' | 'danger'

/**
 * The big card at the top of a page: the page's main status or action. `visual` is the large thing on the
 * left (a status icon, the engine button), `eyebrow` a small capital line above the title, `status` a chip
 * beside it, `actions` the buttons on the right. `compact` is a one-line hero (e.g. a folded status).
 */
export function PageHero({
  title,
  eyebrow,
  status,
  icon: Icon,
  visual,
  tone = 'accent',
  actions,
  children,
  compact,
  label,
  className,
  state,
  searchId
}: {
  title?: ReactNode
  eyebrow?: ReactNode
  status?: ReactNode
  icon?: LucideIcon
  visual?: ReactNode
  tone?: HeroTone
  actions?: ReactNode
  children?: ReactNode
  compact?: boolean
  /** The landmark's name for screen readers. */
  label: string
  className?: string
  /** `data-state` on the hero, for a page's own styles and tests. */
  state?: string
  searchId?: string
}): ReactNode {
  return (
    <section className={`lyt-hero ${className ?? ''}`} data-state={state} data-tone={tone} data-compact={compact ? 'true' : undefined} aria-label={label} data-search-id={searchId}>
      {(visual || Icon) && (
        <div className="lyt-hero-visual">
          {visual ?? (Icon && (
            <span className="lyt-hero-icon" aria-hidden="true">
              <Icon size={compact ? 20 : 34} />
            </span>
          ))}
        </div>
      )}
      <div className="lyt-hero-main">
        {eyebrow && <div className="lyt-eyebrow">{eyebrow}</div>}
        {(title || status) && (
          <div className="lyt-hero-titlerow">
            {title && <h2 className="lyt-hero-title">{title}</h2>}
            {status}
          </div>
        )}
        {children}
      </div>
      {actions && <div className="lyt-hero-actions">{actions}</div>}
    </section>
  )
}

/** A group on a page: an uppercase title with an accent mark, one short subtitle line, optional actions. */
export function Section({ title, sub, actions, children, min, searchId }: Marked & { title: string; sub?: ReactNode; actions?: ReactNode; children: ReactNode }): ReactNode {
  const { allows } = useLevel()
  const id = useId()
  if (!allows(min ?? 'basic')) return null
  return (
    <section className="lyt-section" aria-labelledby={id} data-search-id={searchId}>
      <div className="lyt-section-head">
        <div className="lyt-section-text">
          <h2 id={id}>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {actions && <div className="btn-row">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

/**
 * Cards side by side with fixed column widths: `columns` across on a wide page, fewer as the page gets
 * narrower (measured on the page, not the window). A card with className="span-all" takes a whole row.
 */
export function CardGrid({ columns = 2, children }: { columns?: 1 | 2 | 3; children: ReactNode }): ReactNode {
  return (
    <div className="lyt-grid" data-cols={columns}>
      {children}
    </div>
  )
}

/** Setting rows in a card, with a divider between them and every control in the same right-hand column. */
export function Rows({ children }: { children: ReactNode }): ReactNode {
  return <div className="lyt-rows">{children}</div>
}

/**
 * The text diet's disclosure: a small "More" that unfolds the long explanation. A native <details>, so the
 * keyboard works and a search hit inside it opens it (search/highlight.ts).
 */
export function More({ children, label, title }: { children: ReactNode; label?: string; title?: string }): ReactNode {
  const t = useT()
  return (
    <details className="lyt-more">
      <summary aria-label={title ? t('layout.moreAria', { title }) : undefined}>{label ?? t('layout.more')}</summary>
      <div className="lyt-more-body">{children}</div>
    </details>
  )
}

/**
 * The text diet for an existing long text: its first sentence as the line, the rest behind "More".
 * Use it as a SettingRow's `help`, or alone under any title.
 */
export function HelpLine({ text, title }: { text: string; title?: string }): ReactNode {
  const { line, more } = splitHelp(text)
  return (
    <>
      <span className="desc">{line}</span>
      {more && <More title={title}>{more}</More>}
    </>
  )
}

/** A row inside a Fold registers itself (with its tone) while it is rendered; the returned function unregisters it. */
export type FoldRegister = (row: object, tone: FoldTone) => () => void
export const FoldContext = createContext<FoldRegister | null>(null)

/** Open or closed, per fold, for this session (a page opens the way it was left). */
const foldOpen = new Map<string, boolean>()

/**
 * "More options (n)": the rare rows of a section, folded at its end (docs/vizor-plan-c.md section 5). The count
 * is the SettingRows rendered inside at the current level; with none the fold is not drawn. A row in a
 * warning or danger state opens it (once; it can be closed again) and puts a chip on its label. A native <details>, so a search hit inside
 * opens it (search/highlight.ts). `id` keeps its open state; give it the page and section, e.g. 'games.boost'.
 */
export function Fold({ id, children }: { id: string; children: ReactNode }): ReactNode {
  const t = useT()
  const [rows, setRows] = useState<ReadonlyMap<object, FoldTone>>(() => new Map())
  const [open, setOpen] = useState(() => foldOpen.get(id) ?? false)
  const register = useCallback<FoldRegister>((row, tone) => {
    setRows((m) => new Map(m).set(row, tone))
    return () =>
      setRows((m) => {
        const next = new Map(m)
        next.delete(row)
        return next
      })
  }, [])
  const { count, drawn, needsLook } = foldSummary(rows.values())
  // a row that needs a look opens the fold once; the person can still close it
  useEffect(() => {
    if (needsLook) setOpen(true)
  }, [needsLook])
  return (
    <FoldContext.Provider value={register}>
      <details
        className="lyt-fold"
        hidden={!drawn}
        open={open}
        onToggle={(e) => {
          const now = e.currentTarget.open
          foldOpen.set(id, now)
          setOpen(now)
        }}
      >
        <summary>
          <span className="lyt-row-icon" data-tint="settings" aria-hidden="true">
            <SlidersHorizontal size={18} />
          </span>
          <span className="lyt-fold-label">{t('layout.fold.more', { count })}</span>
          {needsLook && (
            <span className="ds-chip" data-tone="warn">
              {t('layout.fold.needsLook')}
            </span>
          )}
          <ChevronRight className="lyt-fold-chev" size={18} aria-hidden="true" />
        </summary>
        <div className="lyt-rows">{children}</div>
      </details>
    </FoldContext.Provider>
  )
}

export interface SubView {
  id: string
  label: string
  /** One short line under the view's title. */
  sub?: string
  icon: LucideIcon
  min?: DetailLevel
  content: ReactNode
}

/**
 * A page with several groups (Settings): a sub-navigation on the left (on top when the page is narrow)
 * and one group shown at a time. Every group stays mounted and the others are `hidden`, so a search hit in
 * a hidden group opens that group (search/highlight.ts sends REVEAL_VIEW_EVENT). The chosen group is kept
 * per page (search/tabs.ts), so a search entry's `tab` also picks it. Arrow keys, Home and End move.
 */
export function SubNavViews({ page, label, views, initial }: { page: NavPageId; label: string; views: readonly SubView[]; initial: string }): ReactNode {
  const { level } = useLevel()
  const ids = views.map((v) => v.id)
  const [chosen, choose] = useSearchTab(page, ids, initial)
  const listed = visibleViews(views, level)
  const listedIds = listed.map((v) => v.id)
  const active = shownView(listedIds, chosen)
  const base = useId()
  const root = useRef<HTMLDivElement>(null)
  const chooseRef = useRef(choose)
  chooseRef.current = choose

  useEffect(() => {
    const el = root.current
    if (!el) return
    const onReveal = (e: Event): void => {
      const id = (e as CustomEvent<unknown>).detail
      if (typeof id === 'string' && ids.includes(id)) chooseRef.current(id)
    }
    el.addEventListener(REVEAL_VIEW_EVENT, onReveal)
    return () => el.removeEventListener(REVEAL_VIEW_EVENT, onReveal)
  }, [ids.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  const tabId = (id: string): string => `${base}-tab-${id}`
  // on a narrow page the groups scroll sideways: keep the open one in sight
  useEffect(() => {
    const tab = document.getElementById(`${base}-tab-${active}`)
    const list = tab?.parentElement
    if (tab && list && list.scrollWidth > list.clientWidth) list.scrollLeft = tab.offsetLeft - list.clientWidth / 2 + tab.offsetWidth / 2
  }, [active, base])
  const panelId = (id: string): string => `${base}-panel-${id}`
  const onKey = (e: KeyboardEvent): void => {
    const next = viewAfterKey(listedIds, active, e.key)
    if (next === null) return
    e.preventDefault()
    choose(next)
    document.getElementById(tabId(next))?.focus()
  }

  return (
    <div className="lyt-views" ref={root}>
      <nav className="subnav" aria-label={label}>
        <div role="tablist" aria-orientation="vertical" aria-label={label} onKeyDown={onKey}>
          {listed.map((v) => {
            const Icon = v.icon
            const on = v.id === active
            return (
              <button key={v.id} type="button" role="tab" id={tabId(v.id)} aria-selected={on} aria-controls={panelId(v.id)} tabIndex={on ? 0 : -1} data-view={v.id} className="subnav-item" onClick={() => choose(v.id)}>
                <Icon size={17} aria-hidden="true" />
                <span>{v.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
      <div className="lyt-views-body">
        {views.map((v) => {
          const shown = listedIds.includes(v.id)
          const Icon = v.icon
          return (
            <div key={v.id} role="tabpanel" id={panelId(v.id)} aria-labelledby={tabId(v.id)} className="lyt-view" hidden={v.id !== active} {...{ [REVEAL_VIEW_ATTR]: v.id }}>
              {shown && (
                <>
                  <div className="lyt-view-head">
                    <span className="lyt-view-icon" aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <div>
                      <h2>{v.label}</h2>
                      {v.sub && <p>{v.sub}</p>}
                    </div>
                  </div>
                  {v.content}
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
