import { Level } from '../levels'
// screen: the Screen page (from Vizor): resolution list, eye protection and the picture filter
// pdisplay: the page layout (docs/DESIGN.md "Page layout"): a hero with the display's state, then one group at a
// time in a sub-navigation: Picture filter, Eyes & colours, Resolution. The ids 'picture' and 'resolution' are the
// old tabs' (search entries and search/tabs.ts keep working).
import { useEffect, useState, type ReactNode } from 'react'
import { Eye, Monitor, Palette, Plus, Star, Trash2, Undo2 } from 'lucide-react'
import type { ResolutionRow, ScreenState, Size } from '../../../shared/screen'
import type { ScreenColorState } from '../../../shared/screen-color'
import { invoke, on } from '../api'
import { errorMessage } from '../errors'
import { useT } from '../i18n'
import { useApp } from '../state'
import { AsyncButton, Badge, Button, Card, EmptyState, Notice, Spinner } from '../components/ui'
import { Page, PageHeader, PageHero, Rows, Section, SettingRow, StatusChip, SubNavViews, type SubView } from '../components/ds' // pdisplay
import { EyeCard, FilterCard, LooksCard, ProfilesCard, SlidersCard } from './ScreenColor'
import { CustomProblemNotice } from './ScreenCustomProblem' // refresh
import { VisionCard } from './ScreenVision' // cbfilter
import { ResConfirmDialog } from './pivottools/ResConfirmDialog' // pivottools
import { StretchPresetsCard } from './pivottools/StretchPresetsCard' // pivottools
import { EyeHotkeyRow } from './pivottools/EyeHotkeyCard' // pivottools
import './pdisplay.css' // pdisplay

const sizeText = (s: Size): string => `${s.width} x ${s.height}`

function ResolutionCard({ state, setState }: { state: ScreenState; setState: (s: ScreenState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [width, setWidth] = useState('')
  const [height, setHeight] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const act = async (label: string, action: () => Promise<ScreenState>): Promise<void> => {
    const next = await run(label, action)
    if (next) setState(next)
  }

  const rowInfo = (r: ResolutionRow): string => {
    const parts: string[] = []
    if (r.custom) parts.push(t('screen.res.custom'))
    if (r.aspect) parts.push(r.aspect)
    if (r.stretched) parts.push(t('screen.res.stretched'))
    parts.push(r.maxHz === null ? t('screen.res.notListed') : t('screen.res.maxHz', { hz: r.maxHz }))
    return parts.join(', ')
  }

  const add = async (): Promise<void> => {
    const w = Number.parseInt(width, 10)
    const h = Number.parseInt(height, 10)
    await act(t('screen.res.saving'), () => invoke('screen:resAdd', { width: w, height: h }))
    setWidth('')
    setHeight('')
  }

  return (
    <Card searchId="p.display.screen.screen.res.title">
      <div className="stack">
        {state.safeMode && <Notice>{t('screen.res.safeMode')}</Notice>}
        {!state.nvidia && <Notice>{t('screen.res.noNvidia')}</Notice>}
        {state.customProblem && <CustomProblemNotice problem={state.customProblem} native={state.native} setState={setState} />}
        <div role="list" aria-label={t('screen.res.title')}>
          <Rows>
            {state.rows.map((r) => {
              const key = sizeText(r)
              return (
                <div key={key} className="ds-setting-row switch-row sc-res-row" role="listitem">
                  <div className="text sc-res-text">
                    <Button
                      size="small"
                      variant="ghost"
                      iconOnly
                      icon={Star}
                      aria-pressed={r.favourite}
                      aria-label={r.favourite ? t('screen.res.unstar', { size: key }) : t('screen.res.star', { size: key })}
                      onClick={() => void act(t('screen.res.saving'), () => invoke('screen:resFavourite', { width: r.width, height: r.height }, !r.favourite))}
                    />
                    <div className="stack tight">
                      <strong>{key}</strong>
                      <span className="desc">{rowInfo(r)}</span>
                    </div>
                  </div>
                  <div className="ds-setting-row-control">
                    {r.current ? (
                      <Badge tone="ok">{t('screen.res.inUse')}</Badge>
                    ) : (
                      <AsyncButton size="small" onRun={() => act(t('screen.res.applying'), () => invoke('screen:resApply', { width: r.width, height: r.height }))}>
                        {t('screen.res.apply')}
                      </AsyncButton>
                    )}
                    {confirm === key ? (
                      <Button
                        size="small"
                        variant="danger"
                        onClick={() => {
                          setConfirm(null)
                          void act(t('screen.res.saving'), () => invoke('screen:resRemove', { width: r.width, height: r.height }))
                        }}
                      >
                        {t('screen.res.removeConfirm', { size: key })}
                      </Button>
                    ) : (
                      <Button size="small" variant="ghost" iconOnly icon={Trash2} aria-label={t('screen.res.remove', { size: key })} onClick={() => setConfirm(key)} />
                    )}
                  </div>
                </div>
              )
            })}
          </Rows>
        </div>
        <Level min="advanced">
          <div className="sc-res-add">
            <SettingRow title={t('screen.res.addTitle')} help={t('screen.res.addHint')}>
              <div data-search-id="p.display.screen.screen.res.width">
                <input id="res-w" className="input sc-res-num" inputMode="numeric" aria-label={t('screen.res.width')} placeholder={t('screen.res.width')} value={width} onChange={(e) => setWidth(e.target.value)} />
              </div>
              <span className="muted" aria-hidden="true">x</span>
              <div data-search-id="p.display.screen.screen.res.height">
                <input
                  id="res-h"
                  className="input sc-res-num"
                  inputMode="numeric"
                  aria-label={t('screen.res.height')}
                  placeholder={t('screen.res.height')}
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void add()}
                />
              </div>
              <AsyncButton icon={Plus} disabled={width === '' || height === ''} onRun={add}>
                {t('screen.res.add')}
              </AsyncButton>
            </SettingRow>
          </div>
        </Level>
      </div>
    </Card>
  )
}

/** pdisplay: "Go back to …" after a change, in the Resolution section's head. */
function GoBackButton({ state, setState }: { state: ScreenState; setState: (s: ScreenState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const prev = state.previous
  const cur = state.current
  if (!prev || !cur) return null
  if (prev.width === cur.width && prev.height === cur.height && (prev.refreshHz === undefined || prev.refreshHz === cur.refreshHz)) return null
  return (
    <AsyncButton
      size="small"
      variant="ghost"
      icon={Undo2}
      onRun={async () => {
        const next = await run(t('screen.res.applying'), () => invoke('screen:resBack'))
        if (next) setState(next)
      }}
    >
      {prev.refreshHz !== undefined ? t('screen.res.goBackToMode', { size: sizeText(prev), hz: prev.refreshHz }) : t('screen.res.goBackTo', { size: sizeText(prev) })}
    </AsyncButton>
  )
}

/** pdisplay: the page's hero: the mode in use and what changes the colours now. */
function ScreenHero({ state, color }: { state: ScreenState | null; color: ScreenColorState | null }): ReactNode {
  const t = useT()
  const eye = color?.file.eye
  const vision = color?.file.vision
  const anyOn = color !== null && (color.filterOn || eye?.on === true || vision?.on === true)
  return (
    <PageHero
      label={t('screen.lyt.heroAria')}
      icon={Monitor}
      tone={anyOn ? 'ok' : 'accent'}
      eyebrow={t('screen.lyt.eyebrow')}
      title={state?.current ? t('screen.lyt.mode', { width: state.current.width, height: state.current.height, hz: state.current.refreshHz }) : t('screen.loading')}
    >
      {color && eye && vision && (
        <div className="row wrap">
          <StatusChip tone={color.filterOn ? 'on' : 'off'}>{color.filterOn ? t('screen.filter.on') : t('screen.filter.off')}</StatusChip>
          <StatusChip tone={eye.on ? 'on' : 'off'}>{eye.on ? t('screen.lyt.eyeOn', { level: eye.level }) : t('screen.lyt.eyeOff')}</StatusChip>
          <StatusChip tone={vision.on ? 'on' : 'off'}>{vision.on ? t('screen.lyt.visionOn', { preset: t(`screen.vision.preset.${vision.preset}`) }) : t('screen.lyt.visionOff')}</StatusChip>
        </div>
      )}
    </PageHero>
  )
}

export function ScreenPage(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [state, setState] = useState<ScreenState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [color, setColor] = useState<ScreenColorState | null>(null)
  const [colorError, setColorError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('screen:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    invoke('screen:colorGet').then(
      (s) => alive && setColor(s),
      (e: unknown) => alive && setColorError(errorMessage(e))
    )
    // The filter hotkey and the overlay change the state on their own.
    const off = on('screen:color', (s) => setColor(s))
    return () => {
      alive = false
      off()
    }
  }, [])

  const colorLoading = !colorError && !color && <Spinner label={t('screen.loading')} />

  const picture: ReactNode = color ? (
    <>
      <Section title={t('screen.lyt.sec.power')} sub={t('screen.lyt.sec.powerSub')}>
        <FilterCard state={color} setState={setColor} />
      </Section>
      <Section title={t('screen.looks.title')} sub={t('screen.lyt.sec.looksSub')}>
        <LooksCard state={color} setState={setColor} />
      </Section>
      <Section min="advanced" title={t('screen.lyt.sec.tune')} sub={t('screen.lyt.sec.tuneSub')}>
        <SlidersCard state={color} setState={setColor} />
        <ProfilesCard state={color} setState={setColor} />
      </Section>
    </>
  ) : (
    colorLoading
  )

  const eyes: ReactNode = color ? (
    <>
      <Section title={t('screen.eye.title')} sub={t('screen.lyt.sec.eyeSub')}>
        <EyeCard state={color} setState={setColor} extraRows={<EyeHotkeyRow />} /> {/* pivottools: the eye protection key is a row of this card */}
      </Section>
      <Section title={t('screen.vision.title')} sub={t('screen.lyt.sec.visionSub')}>
        <VisionCard state={color} setState={setColor} /> {/* cbfilter */}
      </Section>
    </>
  ) : (
    colorLoading
  )

  const resolution: ReactNode = error ? (
    <EmptyState icon={Monitor} title={t('screen.loadFailed')}>
      {error}
    </EmptyState>
  ) : !state ? (
    <Spinner label={t('screen.loading')} />
  ) : (
    <>
      {state.problem && (
        <Notice tone="warn">
          {state.problem}{' '}
          <AsyncButton
            size="small"
            variant="ghost"
            onRun={async () => {
              const next = await run(t('screen.resetBroken'), () => invoke('screen:resetBroken'))
              if (next) setState(next)
            }}
          >
            {t('screen.resetBroken')}
          </AsyncButton>
        </Notice>
      )}
      <Section title={t('screen.lyt.sec.sizes')} sub={t('screen.lyt.sec.resSub')} actions={<GoBackButton state={state} setState={setState} />}>
        <ResolutionCard state={state} setState={setState} />
        <StretchPresetsCard state={state} setState={setState} /> {/* pivottools: 4:3 / 5:4 / 16:10 in one click */}
      </Section>
    </>
  )

  const views: SubView[] = [
    { id: 'picture', label: t('screen.filter.title'), sub: t('screen.lyt.view.pictureSub'), icon: Palette, content: picture },
    { id: 'eye', label: t('screen.lyt.view.eyes'), sub: t('screen.lyt.view.eyesSub'), icon: Eye, content: eyes },
    { id: 'resolution', label: t('screen.res.title'), sub: t('screen.lyt.view.resolutionSub'), icon: Monitor, content: resolution }
  ]

  return (
    <Page className="pd-page">
      <PageHeader title={t('screen.title')} description={t('screen.lyt.sub')} />
      <ScreenHero state={state} color={color} />
      {colorError && <Notice tone="danger">{t('screen.color.loadFailed', { error: colorError })}</Notice>}
      {color?.loadError && (
        <Notice tone="warn">
          {color.loadError}{' '}
          <AsyncButton
            size="small"
            variant="ghost"
            onRun={async () => {
              const next = await run(t('screen.color.resetBroken'), () => invoke('screen:colorResetBroken'))
              if (next) setColor(next)
            }}
          >
            {t('screen.color.resetBroken')}
          </AsyncButton>
        </Notice>
      )}
      <SubNavViews page="screen" label={t('screen.lyt.views')} views={views} initial="picture" />
      <ResConfirmDialog onSettled={setState} /> {/* pivottools: keep the new resolution within 15 s or it goes back */}
    </Page>
  )
}
