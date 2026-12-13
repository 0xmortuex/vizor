import { useEffect, useState, type ReactNode } from 'react'
import { Eye, EyeOff, Gauge, Info } from 'lucide-react'
import type { OverlayPosition } from '../../../shared/schemas'
import type { OverlayMetrics } from '../../../shared/types'
import { invoke, on } from '../api'
import { useApp, useNow } from '../state'
import { AsyncButton, Card, HotkeyInput, Notice, Segmented, Switch } from '../components/ui'
import { CardGrid, Page, PageHeader, PageHero, Rows, Section, SettingRow } from '../components/ds' // pdisplay
import { overlayCardLook, overlayLookOf, type OverlayColorMode } from '../../../shared/overlay-look' // ovtheme
import { Term } from '../components/Term'
import { nodeMark, OverlayCard, overlayNotes, withNodes } from '../overlay-view'
import { useI18n } from '../i18n'
import { pretty } from '../format' // pdisplay
import { FpsDiagPanel } from '../components/FpsDiagPanel'
import { FrametimeCard } from '../components/FrametimeCard' // extras
import { LagLiveBadge } from '../components/LagPanels' // lag
import { useLagLive } from '../hooks' // lag
import { ThrottleLive } from '../components/ThrottleCard' // throttle
import '../overlay.css'
import './pdisplay.css' // pdisplay
import { QuickPanelCard } from './QuickPanelCard' // quickpanel
import { LatencyBadgeCard, LatencyBadgeSwitch } from '../components/LatencyBadgeCard' // latbadge
import { BoundBadgeCard, BoundBadgeSwitch } from '../components/BoundBadgeCard' // bound
import { Slider } from '../components/controls'

/** The corner buttons; each has a name `overlay.corner.<id>`. */
const CORNERS: readonly OverlayPosition[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']

/*
 * pdisplay: the page layout (docs/DESIGN.md "Page layout"): a hero with the live preview and Show/Hide, then
 * "Your overlay" (what it shows | look and position), the quick panel, Advanced live readings and Debug.
 */
export function OverlayPage(): ReactNode {
  const { t, fmt } = useI18n()
  const { data, status, run } = useApp()
  const { live: lagLive } = useLagLive() // lag
  const now = useNow()
  const o = data.settings.overlay
  // The live readings the overlay window gets, so this page can say why a value is missing.
  const [live, setLive] = useState<OverlayMetrics | null>(null)
  useEffect(() => on('overlay:metrics', setLive), [])
  const metrics = status.overlay.visible ? live : null
  const notes = overlayNotes(o, metrics, t)
  const save = (patch: Partial<typeof o>): void => {
    void run(t('overlay.page.save'), () => invoke('settings:update', { overlay: { ...o, ...patch } }))
  }
  const visible = status.overlay.visible
  return (
    <Page className="pd-page">
      <PageHeader title={t('overlay.page.title')} description={t('overlay.lyt.sub')} />

      <PageHero
        label={t('overlay.lyt.heroAria')}
        tone={visible ? 'ok' : 'accent'}
        visual={
          <div className="ov-hero-preview" style={{ opacity: o.opacity }} aria-label={t('overlay.page.preview')} role="img">
            <OverlayCard settings={o} metrics={metrics} now={now} look={overlayCardLook(overlayLookOf(data.settings), o.colors ?? 'theme')} />
          </div>
        }
        eyebrow={t('overlay.lyt.eyebrow')}
        title={visible ? t('overlay.lyt.shown') : t('overlay.lyt.hidden')}
        actions={
          <AsyncButton variant={visible ? 'default' : 'primary'} icon={visible ? EyeOff : Eye} onRun={() => run(t('overlay.page.title'), () => invoke('overlay:toggle'))}>
            {visible ? t('overlay.page.hide') : t('overlay.page.show')}
          </AsyncButton>
        }
      >
        {o.hotkey && <p>{t('overlay.lyt.heroKey', { key: pretty(o.hotkey) })}</p>}
      </PageHero>

      <Section title={t('overlay.lyt.sec.setup')} sub={t('overlay.lyt.sec.setupSub')}>
        <CardGrid columns={2}>
          <Card title={t('overlay.page.whatShows')} icon={Info} searchId="overlay.shows">
            <div className="stack">
              <Rows>
                <SettingRow
                  searchId="p.display.overlay.overlay.page.fpsTitle"
                  title={t('overlay.page.fpsTitle')}
                  desc={t('overlay.lyt.fpsDesc')}
                  more={
                    <div className="stack tight">
                      <span>
                        {status.overlay.fps === 'presentmon' ? (
                          <>
                            {withNodes(t('overlay.page.fpsFrom', { presentmon: nodeMark('presentmon') }), { presentmon: <Term id="presentmon" /> })} {status.overlay.fpsNote}{' '}
                          </>
                        ) : (
                          <>{status.overlay.fpsNote} </>
                        )}
                        {withNodes(t('overlay.page.lows', { low1: nodeMark('low1'), low01: nodeMark('low01') }), {
                          low1: <Term id="low1">{t('overlay.page.low1')}</Term>,
                          low01: <Term id="low01">{t('overlay.page.low01')}</Term>
                        })}
                      </span>
                      <strong>{t('overlay.page.aboutFpsTitle')}</strong>
                      <span>
                        {withNodes(t('overlay.page.aboutFps', { fps: nodeMark('fps'), presentmon: nodeMark('presentmon'), etw: nodeMark('etw'), helper: nodeMark('helper') }), {
                          fps: <Term id="fps" />,
                          presentmon: <Term id="presentmon" />,
                          etw: <Term id="etw" />,
                          helper: <Term id="helper" />
                        })}
                      </span>
                    </div>
                  }
                >
                  <Switch checked={o.showFps} label={t('overlay.page.fpsTitle')} onChange={(v) => save({ showFps: v })} />
                </SettingRow>
                <SettingRow searchId="p.display.overlay.overlay.page.ping" title={t('overlay.page.ping')} desc={t('overlay.page.pingDesc', { target: data.settings.pingTargets[0]?.label ?? t('overlay.page.pingFirstTarget') })}>
                  <Switch checked={o.showPing} label={t('overlay.page.ping')} onChange={(v) => save({ showPing: v })} />
                </SettingRow>
                <SettingRow searchId="p.display.overlay.overlay.page.cpuTitle" title={t('overlay.page.cpuTitle')} help={t('overlay.page.cpuDesc')}>
                  <Switch checked={o.showCpu} label={t('overlay.page.cpuTitle')} onChange={(v) => save({ showCpu: v })} />
                </SettingRow>
                <SettingRow searchId="p.display.overlay.overlay.page.gpuTitle" title={t('overlay.page.gpuTitle')} help={t('overlay.page.gpuDesc')}>
                  <Switch checked={o.showGpu} label={t('overlay.page.gpuTitle')} onChange={(v) => save({ showGpu: v })} />
                </SettingRow>
                <SettingRow searchId="p.display.overlay.overlay.page.clock" title={t('overlay.page.clock')}>
                  <Switch checked={o.showClock} label={t('overlay.page.clock')} onChange={(v) => save({ showClock: v })} />
                </SettingRow>
                <LatencyBadgeSwitch searchId="latbadge.switch" choice={o.showLatencyBadges} onChange={(v) => save({ showLatencyBadges: v })} /> {/* latbadge */}
                <BoundBadgeSwitch searchId="bound.switch" choice={o.showBoundBadge} onChange={(v) => save({ showBoundBadge: v })} /> {/* bound */}
              </Rows>
              {notes.length > 0 && (
                <Notice tone="info" title={t('overlay.page.whyMissing')}>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </Notice>
              )}
            </div>
          </Card>

          <Card title={t('overlay.page.look')} icon={Gauge} searchId="overlay.look">
            <Rows>
              <div className="ds-setting-row ov-corner-row">
                <div className="text">
                  <span>{t('overlay.page.corner')}</span>
                </div>
                <div className="ds-setting-row-control">
                  <div className="corner-picker" role="group" aria-label={t('overlay.page.cornerGroup')}>
                    {CORNERS.map((id) => (
                      <button key={id} type="button" aria-pressed={o.position === id} onClick={() => save({ position: id })}>
                        {t(`overlay.corner.${id}`)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {/* ovtheme: begin */}
              <SettingRow searchId="ovtheme.colors" title={t('overlay.page.colors')} help={t('overlay.page.colorsHint')}>
                <Segmented<OverlayColorMode>
                  label={t('overlay.page.colors')}
                  value={o.colors ?? 'theme'}
                  options={[
                    { value: 'theme', label: t('overlay.page.colorsTheme') },
                    { value: 'classic', label: t('overlay.page.colorsClassic') }
                  ]}
                  onChange={(colors) => save({ colors })}
                />
              </SettingRow>
              {/* ovtheme: end */}
              <SettingRow title={t('overlay.page.opacity', { value: fmt.percent(Math.round(o.opacity * 100)) })}>
                <Slider id="ov-opacity" className="ov-range" min={30} max={100} step={5} aria-label={t('overlay.page.opacity', { value: fmt.percent(Math.round(o.opacity * 100)) })} value={Math.round(o.opacity * 100)} onChange={(e) => save({ opacity: Number(e.target.value) / 100 })} />
              </SettingRow>
              <SettingRow
                searchId="p.display.overlay.overlay.page.hotkey"
                title={t('overlay.page.hotkey')}
                desc={t('overlay.page.hotkeyHint')}
                extra={status.hotkeys.overlay && <Notice tone="warn">{status.hotkeys.overlay}</Notice>}
              >
                <HotkeyInput label={t('overlay.page.hotkeyLabel')} value={o.hotkey} onChange={(hotkey) => save({ hotkey })} />
              </SettingRow>
            </Rows>
          </Card>
        </CardGrid>
      </Section>

      <Section title={t('overlay.lyt.sec.quick')} sub={t('overlay.lyt.sec.quickSub')}>
        <QuickPanelCard /> {/* quickpanel */}
      </Section>

      <Section min="advanced" title={t('overlay.lyt.sec.live')} sub={t('overlay.lyt.sec.liveSub')}>
        <CardGrid columns={2}>
          <LatencyBadgeCard searchId="latbadge.card" choice={o.showLatencyBadges} metrics={metrics} /> {/* latbadge */}
          <BoundBadgeCard searchId="bound.card" choice={o.showBoundBadge} metrics={metrics} /> {/* bound */}
          {/* extras: begin */}
          <FrametimeCard metrics={metrics} />
          {/* extras: end */}
          {/* lag: begin */}
          <Card searchId="p.display.overlay.overlay.page.lagDetective" title={t('overlay.page.lagDetective')} icon={Gauge}>
            <LagLiveBadge live={lagLive} />
          </Card>
          {/* lag: end */}
          {/* throttle: begin */}
          <ThrottleLive metrics={metrics} />
          {/* throttle: end */}
        </CardGrid>
      </Section>

      <Section min="debug" title={t('overlay.lyt.sec.debug')} sub={t('overlay.lyt.sec.debugSub')}>
        <FpsDiagPanel />
      </Section>
    </Page>
  )
}
