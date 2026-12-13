import { BRAND_COLORS, BRAND_V_POINTS, BRAND_VISOR_POINTS } from '../../../shared/brand'
import { requestSearchTab } from '../search/tabs' // layout
import { useLevel } from '../levels'
/**
 * The app's frame (docs/DESIGN.md): the header with the search and the window buttons, and the navigation in
 * one of two layouts read from one model (src/shared/nav.ts):
 *  - 'grouped' (layout B, the default): one sidebar with the running game on top, the pages under group
 *    headings, and Settings plus the detail level in the footer;
 *  - 'rail' (layout A): an icon rail of the groups, and a panel with the current group's pages.
 */
import type { ReactNode } from 'react'
import { Gamepad2, Minus, Square, X } from 'lucide-react'
import { APP_NAME } from '../../../shared/app'
import { canonicalPage, effectiveNavLayout, firstPageOf, groupOf, NAV_FOOTER_PAGE, visibleNav, type NavGroup, type NavPage } from '../../../shared/nav'
import { useApp, type PageId } from '../state'
import { useT } from '../i18n'
import { invoke } from '../api'
import { NAV_ICONS } from './nav-icons'
import { HelperBadge } from './status'
import { NotificationBell } from './NotificationBell' // extras: notification centre
import { VoiceListeningBadge } from './VoicePanel' // voice: the microphone-open mark
import { SearchBar } from './SearchBar'
import { LiveBar } from './LiveBar' // planc
import { useDoctorLast } from '../hooks' // planc
import { doctorTone } from '../../../shared/livebar' // planc
import { Switch } from './ui'
import './shell.css'

export function Logo({ size = 22 }: { size?: number }): ReactNode {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill={BRAND_COLORS.stone} />
      <polygon points={BRAND_V_POINTS.map((point) => point.join(',')).join(' ')} fill={BRAND_COLORS.ivory} />
      <polygon points={BRAND_VISOR_POINTS.map((point) => point.join(',')).join(' ')} fill={BRAND_COLORS.sand} />
    </svg>
  )
}

function Brand(): ReactNode {
  return (
    <div className="brand">
      <Logo size={26} />
      <span className="brand-name">{APP_NAME}</span>
    </div>
  )
}

/** Pages with something switched on get a dot. */
function useActivePages(): Partial<Record<PageId, boolean>> {
  const { status } = useApp()
  return {
    bypass: status.bypass.state === 'running',
    boost: status.boost.active !== null,
    overlay: status.overlay.visible,
    crosshair: status.crosshair.visible,
    gamma: status.gamma.active !== 'off',
    games: status.runningGames.length > 0
  }
}

/** The header: the search (always visible, Ctrl+K), the status marks, notifications and the window buttons. */
export function AppHeader({ withBrand }: { withBrand: boolean }): ReactNode {
  const { info, status } = useApp()
  const t = useT()
  const running = status.runningGames[0]
  return (
    <header className="app-header">
      {withBrand && <Brand />}
      <SearchBar />
      {withBrand && running && (
        <span className="header-game" role="status">
          <span className="dot" aria-hidden="true" />
          {running.name}
          <span className="sr-only"> {t('ui.nav.running')}</span>
        </span>
      )}
      <div className="spacer" />
      {info.safeMode && <span className="badge accent">{t('shell.safeModeBadge')}</span>}
      <VoiceListeningBadge /> {/* voice */}
      <div className="win-buttons">
        <NotificationBell />
        <button type="button" aria-label={t('shell.minimize')} title={t('shell.minimize')} onClick={() => void invoke('window:minimize')}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <button type="button" aria-label={t('shell.maximize')} title={t('shell.maximize')} onClick={() => void invoke('window:toggleMaximize')}>
          <Square size={13} aria-hidden="true" />
        </button>
        <button type="button" className="close" aria-label={t('shell.closeLabel')} title={t('shell.closeTitle')} onClick={() => void invoke('window:hide')}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}

/** One page button. `.nav-item` and `data-nav` are what the probe scripts click. */
function NavItem({ p, compact }: { p: NavPage; compact?: boolean }): ReactNode {
  const { page, go } = useApp()
  const t = useT()
  const active = useActivePages()
  const Icon = NAV_ICONS[p.icon]
  const current = canonicalPage(page) === p.id
  return (
    <button type="button" className="nav-item" data-nav={p.id} aria-current={current ? 'page' : undefined} onClick={() => go(p.id)}>
      {!compact && <Icon size={18} aria-hidden="true" />}
      <span className="nav-label">{t(`shell.nav.${p.id}`)}</span>
      {p.id === 'doctor' && <DoctorBadge /> /* planc */}
      {active[p.id] && (
        <>
          <span className="nav-dot" title={t('shell.active')} aria-hidden="true" />
          <span className="sr-only">{t('shell.activeSr')}</span>
        </>
      )}
    </button>
  )
}

/** planc: a warning or danger dot on Doctor when its last result needs a look. Nothing when it passed or never ran. */
function DoctorBadge(): ReactNode {
  const t = useT()
  const { last } = useDoctorLast()
  const tone = doctorTone(last)
  if (!last || (tone !== 'warn' && tone !== 'danger')) return null
  const text = tone === 'danger' ? t('doctor.page.failed', { count: last.counts.fail }) : t('doctor.page.toLook', { count: last.counts.warn })
  return (
    <>
      <span className="nav-dot" data-tone={tone} title={text} aria-hidden="true" />
      <span className="sr-only">{text}</span>
    </>
  )
}

/** Basic | Advanced, and the Debug switch while Advanced is on. */
export function LevelSwitch(): ReactNode {
  const t = useT()
  const { uiLevel, debugOn, setUiLevel, setDebug } = useLevel()
  return (
    <div className="level-switch">
      <div className="level-seg" role="group" aria-label={t('ui.level.label')}>
        {(['basic', 'advanced'] as const).map((l) => (
          <button key={l} type="button" aria-pressed={uiLevel === l} onClick={() => void setUiLevel(l)}>
            {t(`ui.level.${l}`)}
          </button>
        ))}
      </div>
      {uiLevel === 'advanced' && (
        <div className="level-debug">
          <span id="level-debug-label">{t('ui.level.debugToggle')}</span>
          <Switch checked={debugOn} label={t('ui.level.debugToggle')} onChange={(v) => void setDebug(v)} />
        </div>
      )}
    </div>
  )
}

/** The game running now (layout B's sidebar top). */
function RunningGameCard(): ReactNode {
  const { status, go } = useApp()
  const t = useT()
  const games = status.runningGames
  const first = games[0]
  if (!first) {
    return (
      <div className="game-card idle">
        <span className="game-mark" aria-hidden="true">
          <Gamepad2 size={18} />
        </span>
        <div className="game-text">
          <span className="game-name">{t('ui.nav.noGame')}</span>
          <span className="game-state">{t('ui.nav.noGameHint')}</span>
        </div>
      </div>
    )
  }
  const boosted = status.boost.active?.gameId === first.gameId
  return (
    <button type="button" className="game-card" onClick={() => go('games', first.gameId)} aria-label={`${t('ui.nav.runningGame')}: ${first.name}`}>
      <span className="game-mark" aria-hidden="true">
        {first.name.slice(0, 1).toLocaleUpperCase()}
      </span>
      <span className="game-text">
        <span className="game-name">{first.name}</span>
        <span className="game-state">
          {boosted ? t('ui.nav.runningBoost') : t('ui.nav.running')}
          {games.length > 1 && ` · ${t('ui.nav.runningMore', { count: games.length - 1 })}`}
        </span>
      </span>
    </button>
  )
}

function HelperLine(): ReactNode {
  const { status, go } = useApp()
  const t = useT()
  if (status.helper.state !== 'not-installed') return null
  return (
    <button
      type="button"
      className="helper-line"
      onClick={() => {
        requestSearchTab('settings', 'general') // layout: the helper is in Settings › General
        go('settings')
      }}
    >
      <span>{t('ui.nav.helperMissing')}</span>
      <HelperBadge h={status.helper} />
    </button>
  )
}

/** Layout B: one sidebar with the groups as headings. */
function GroupedSidebar(): ReactNode {
  const { page } = useApp()
  const t = useT()
  const { level } = useLevel()
  const groups = visibleNav(level, page)
  return (
    <nav className="sidebar grouped" aria-label={t('shell.sidebarLabel')}>
      <Brand />
      <RunningGameCard />
      <div className="nav-groups">
        {groups.map((g) => (
          <div key={g.id} className="nav-group" role="group" aria-labelledby={`nav-h-${g.id}`} data-tint={g.id}>
            <div className="nav-heading" id={`nav-h-${g.id}`}>
              {t(`ui.nav.group.${g.id}`)}
            </div>
            {g.pages.map((p) => (
              <NavItem key={p.id} p={p} />
            ))}
          </div>
        ))}
      </div>
      <div className="sidebar-foot">
        <HelperLine />
        <NavItem p={NAV_FOOTER_PAGE} />
        <LevelSwitch />
      </div>
    </nav>
  )
}

/** Layout A: the rail of groups, and the panel with the pages of the group the current page is in. */
function RailNav(): ReactNode {
  const { page, go } = useApp()
  const t = useT()
  const { level } = useLevel()
  const groups = visibleNav(level, page)
  const here: NavGroup | null = groupOf(page)
  const active = useActivePages()
  const SettingsIcon = NAV_ICONS[NAV_FOOTER_PAGE.icon]
  const shown = groups.find((g) => g.id === here?.id)
  return (
    <>
      <nav className="rail" aria-label={t('ui.nav.sections')}>
        {groups.map((g) => {
          const Icon = NAV_ICONS[g.icon]
          const current = here?.id === g.id
          const on = g.pages.some((p) => active[p.id])
          return (
            <button key={g.id} type="button" className="rail-item" aria-current={current ? 'true' : undefined} onClick={() => go(firstPageOf(g.id, level, page))}>
              <Icon size={20} aria-hidden="true" />
              <span>{t(`ui.nav.group.${g.id}`)}</span>
              {on && <span className="nav-dot" aria-hidden="true" />}
            </button>
          )
        })}
        <div className="grow" />
        <button type="button" className="rail-item" data-nav="settings" aria-current={page === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
          <SettingsIcon size={20} aria-hidden="true" />
          <span>{t('shell.nav.settings')}</span>
        </button>
      </nav>
      <nav className="section-panel" aria-label={shown ? t('ui.nav.sectionPages', { group: t(`ui.nav.group.${shown.id}`) }) : t('shell.nav.settings')}>
        <div className="nav-heading">{shown ? t(`ui.nav.group.${shown.id}`) : t('shell.nav.settings')}</div>
        {shown ? shown.pages.map((p) => <NavItem key={p.id} p={p} />) : <NavItem p={NAV_FOOTER_PAGE} />}
        <div className="grow" />
        <div className="sidebar-foot">
          <HelperLine />
          <span className="level-hint">{t('ui.level.footerHint')}</span>
          <LevelSwitch />
        </div>
      </nav>
    </>
  )
}

/** The whole frame around the page. */
export function ShellFrame({ children }: { children: ReactNode }): ReactNode {
  const { data } = useApp()
  const t = useT()
  const layout = effectiveNavLayout(data.settings)
  return (
    <div className="shell" data-layout={layout}>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        {t('shell.skipToPage')}
      </a>
      {layout === 'grouped' ? (
        <>
          <GroupedSidebar />
          <AppHeader withBrand={false} />
        </>
      ) : (
        <>
          <AppHeader withBrand />
          <RailNav />
        </>
      )}
      <LiveBar /> {/* planc */}
      {children}
    </div>
  )
}
