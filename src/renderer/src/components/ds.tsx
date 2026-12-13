/**
 * The design-system components of the redesign (docs/DESIGN.md). Big tiles with a small capital label and a
 * large value, big toggle cards, section headers, status chips and setting rows. Every one:
 *  - takes `min` (a detail level): below it the component renders nothing;
 *  - takes `searchId`: the `data-search-id` a search result scrolls to (register it in src/renderer/src/search/);
 *  - uses only the theme variables, so it works with every theme, contrast mode, style and size.
 */
import { useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import type { DetailLevel } from '../../../shared/levels'
import type { TintGroup } from '../../../shared/themes'
import { useT } from '../i18n'
import { useLevel } from '../levels'
import { Switch } from './ui'
import { FoldContext, HelpLine, More } from './layout' // layout
import './ds.css'

// layout: the page layout system lives in layout.tsx; one import surface for pages
export { CardGrid, Fold, HelpLine, More, Page, PageHeader, PageHero, Rows, Section, SubNavViews, type Crumb, type HeroTone, type SubView } from './layout'
export { PresetCards, ReadyRing, Slider, StretchPreview, type PresetCardOption } from './controls'

interface Marked {
  /** The detail level needed to show it. Absent: Basic (always shown). */
  min?: DetailLevel
  /** `data-search-id` for the search to scroll to. */
  searchId?: string
}

function useShown(min: DetailLevel | undefined): boolean {
  const { allows } = useLevel()
  return allows(min ?? 'basic')
}

export type ChipTone = 'on' | 'off' | 'ok' | 'warn' | 'danger' | 'info'

/** A small rounded state label: ON / OFF, Installed, Needs attention. */
export function StatusChip({ tone, children }: { tone: ChipTone; children: ReactNode }): ReactNode {
  return (
    <span className="ds-chip" data-tone={tone}>
      {children}
    </span>
  )
}

/** "Advanced" / "Debug" on something above the level in effect (search results, previews). */
export function LevelTag({ level }: { level: DetailLevel }): ReactNode {
  const t = useT()
  if (level === 'basic') return null
  return (
    <span className="ds-level-tag" data-level={level}>
      {level === 'debug' ? t('ui.ds.debugTag') : t('ui.ds.advancedTag')}
    </span>
  )
}

/** A heading above a group of tiles or cards: a small capital label, an optional line, optional actions. */
export function SectionHeader({ title, sub, actions, min, searchId }: Marked & { title: string; sub?: ReactNode; actions?: ReactNode }): ReactNode {
  if (!useShown(min)) return null
  return (
    <div className="ds-section-header" data-search-id={searchId}>
      <div>
        <h2>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="btn-row">{actions}</div>}
    </div>
  )
}

/** A grid of tiles, 4 across on a wide window, fewer on a narrow one. `auto` (layout): as many as fit, at least 200px each, so 5 tiles stay in one row. */
export function TileGrid({ children, columns = 4 }: { children: ReactNode; columns?: 2 | 3 | 4 | 'auto' }): ReactNode {
  return (
    <div className="ds-tile-grid" data-cols={columns}>
      {children}
    </div>
  )
}

/**
 * A big tile: small capital label, a big value, a hint line, and a state chip. With `onClick` the whole tile
 * is one button (it opens the details); without, it is a plain panel.
 */
export function Tile({
  label,
  value,
  hint,
  chip,
  icon: Icon,
  onClick,
  ariaLabel,
  active,
  min,
  searchId
}: Marked & { label: string; value: ReactNode; hint?: ReactNode; chip?: { tone: ChipTone; text: string }; icon?: LucideIcon; onClick?: () => void; ariaLabel?: string; /** layout: on / running: an accent glow */ active?: boolean }): ReactNode {
  if (!useShown(min)) return null
  const body = (
    <>
      <span className="ds-tile-top">
        <span className="ds-tile-label">
          {Icon && (
            <span className="ds-tile-icon" aria-hidden="true">
              <Icon size={16} />
            </span>
          )}
          {label}
        </span>
        {chip && <StatusChip tone={chip.tone}>{chip.text}</StatusChip>}
      </span>
      <span className="ds-tile-value">{value}</span>
      {hint && <span className="ds-tile-hint">{hint}</span>}
    </>
  )
  if (onClick) {
    return (
      <button type="button" className="ds-tile" data-clickable="true" data-active={active ? 'true' : undefined} data-search-id={searchId} onClick={onClick} aria-label={ariaLabel}>
        {body}
      </button>
    )
  }
  return (
    <div className="ds-tile" data-active={active ? 'true' : undefined} data-search-id={searchId}>
      {body}
    </div>
  )
}

/**
 * One big on/off choice with its explanation, and the details folded underneath ("details on click").
 * The switch is the only control on the card's top line, so a player sees what it does and whether it is on.
 */
export function BigToggleCard({
  title,
  desc,
  checked,
  onChange,
  icon: Icon,
  disabled,
  details,
  min,
  searchId
}: Marked & { title: string; desc?: ReactNode; checked: boolean; onChange: (v: boolean) => void; icon?: LucideIcon; disabled?: boolean; details?: ReactNode }): ReactNode {
  const t = useT()
  const [open, setOpen] = useState(false)
  const descId = useId()
  const detailsId = useId()
  if (!useShown(min)) return null
  return (
    <section className="ds-toggle-card" data-on={checked} data-search-id={searchId} aria-label={title}>
      <div className="ds-toggle-top">
        {Icon && (
          <span className="ds-toggle-icon" aria-hidden="true">
            <Icon size={20} />
          </span>
        )}
        <div className="ds-toggle-text">
          <h3>{title}</h3>
          {desc && <p id={descId}>{desc}</p>}
        </div>
        <StatusChip tone={checked ? 'on' : 'off'}>{checked ? t('ui.ds.on') : t('ui.ds.off')}</StatusChip>
        <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} describedBy={desc ? descId : undefined} />
      </div>
      {details && (
        <>
          <button type="button" className="ds-details-btn" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen((o) => !o)}>
            {t('ui.ds.details')}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
          <div className="ds-details" id={detailsId} hidden={!open}>
            {details}
          </div>
        </>
      )}
    </section>
  )
}

/**
 * One setting: its name and one short line on the left, its control in the right-hand column (layout.css).
 * The text diet (docs/DESIGN.md): `desc` is one short line; a longer explanation goes in `more` (behind a
 * "More" disclosure), or pass an existing long text as `help`: its first sentence stays, the rest folds.
 * `extra` (a warning, a refused key) goes under the row, full width. Mark Advanced or Debug ones with `min`;
 * give `searchId` and register it to make it searchable.
 * `icon`: a tinted badge on the left, in the page's group colour (or `tint`). `tone`: the row is in a warning
 * or danger state; inside a Fold that opens the fold. A row inside a Fold counts towards its "(n)".
 */
export function SettingRow({
  title,
  desc,
  help,
  more,
  extra,
  children,
  icon: Icon,
  tint,
  tone,
  min,
  searchId
}: Marked & { title: string; desc?: ReactNode; help?: string; more?: ReactNode; extra?: ReactNode; children: ReactNode; icon?: LucideIcon; tint?: TintGroup; tone?: 'warn' | 'danger' }): ReactNode {
  const shown = useShown(min)
  const register = useContext(FoldContext)
  const self = useRef({}).current
  const foldTone = tone ?? null
  useLayoutEffect(() => (shown && register ? register(self, foldTone) : undefined), [shown, register, self, foldTone])
  if (!shown) return null
  return (
    <div className="ds-setting-row switch-row" data-search-id={searchId} data-icon={Icon ? 'true' : undefined} data-tone={tone}>
      {Icon && (
        <span className="lyt-row-icon" data-tint={tint} aria-hidden="true">
          <Icon size={18} />
        </span>
      )}
      <div className="text">
        <span>{title}</span>
        {desc && <span className="desc">{desc}</span>}
        {help !== undefined && <HelpLine text={help} title={title} />}
        {more && <More title={title}>{more}</More>}
      </div>
      <div className="ds-setting-row-control">{children}</div>
      {extra && <div className="ds-setting-row-extra">{extra}</div>}
    </div>
  )
}
