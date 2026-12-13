import { Level } from '../levels'
import { useSearchTab } from '../search/tabs'
// screen: the Screen page (from Vizor): resolution list, eye protection and the picture filter
import { useEffect, useState, type ReactNode } from 'react'
import { Monitor, Plus, Star, Trash2, Undo2 } from 'lucide-react'
import type { ResolutionRow, ScreenState, Size } from '../../../shared/screen'
import type { ScreenColorState } from '../../../shared/screen-color'
import { invoke, on } from '../api'
import { errorMessage } from '../errors'
import { useT } from '../i18n'
import { useApp } from '../state'
import { AsyncButton, Badge, Button, Card, EmptyState, Field, Notice, PageHead, Segmented, Spinner } from '../components/ui'
import { EyeCard, FilterCard, LooksCard, ProfilesCard, SlidersCard } from './ScreenColor'
import { CustomProblemNotice } from './ScreenCustomProblem' // refresh
import { VisionCard } from './ScreenVision' // cbfilter
import { ResConfirmDialog } from './pivottools/ResConfirmDialog' // pivottools
import { StretchPresetsCard } from './pivottools/StretchPresetsCard' // pivottools
import { EyeHotkeyCard } from './pivottools/EyeHotkeyCard' // pivottools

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
    <Card searchId="p.display.screen.screen.res.title"
      title={t('screen.res.title')}
      icon={Monitor}
      actions={state.current && <span className="small muted">{t('screen.res.now', { width: state.current.width, height: state.current.height, hz: state.current.refreshHz })}</span>}
    >
      <div className="stack">
        <p className="small muted">{t('screen.res.sub')}</p>
        {state.safeMode && <Notice>{t('screen.res.safeMode')}</Notice>}
        {!state.nvidia && <Notice>{t('screen.res.noNvidia')}</Notice>}
        {state.customProblem && <CustomProblemNotice problem={state.customProblem} native={state.native} setState={setState} />}
        <div className="stack tight" role="list">
          {state.rows.map((r) => {
            const key = sizeText(r)
            return (
              <div key={key} className="row between" role="listitem">
                <div className="row">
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
                    <span className="small muted">{rowInfo(r)}</span>
                  </div>
                </div>
                <div className="row">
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
        </div>
        {state.previous &&
          state.current &&
          (state.previous.width !== state.current.width ||
            state.previous.height !== state.current.height ||
            (state.previous.refreshHz !== undefined && state.previous.refreshHz !== state.current.refreshHz)) && (
          <div>
            <AsyncButton size="small" variant="ghost" icon={Undo2} onRun={() => act(t('screen.res.applying'), () => invoke('screen:resBack'))}>
              {state.previous.refreshHz !== undefined
                ? t('screen.res.goBackToMode', { size: sizeText(state.previous), hz: state.previous.refreshHz })
                : t('screen.res.goBackTo', { size: sizeText(state.previous) })}
            </AsyncButton>
          </div>
        )}
        <Level min="advanced"><div className="stack tight">
          <strong>{t('screen.res.addTitle')}</strong>
          <div className="row wrap">
            <Field searchId="p.display.screen.screen.res.width" label={t('screen.res.width')} htmlFor="res-w">
              <input id="res-w" className="input" inputMode="numeric" value={width} onChange={(e) => setWidth(e.target.value)} style={{ width: 110 }} />
            </Field>
            <Field searchId="p.display.screen.screen.res.height" label={t('screen.res.height')} htmlFor="res-h">
              <input
                id="res-h"
                className="input"
                inputMode="numeric"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void add()}
                style={{ width: 110 }}
              />
            </Field>
            <AsyncButton icon={Plus} disabled={width === '' || height === ''} onRun={add}>
              {t('screen.res.add')}
            </AsyncButton>
          </div>
          <p className="small muted">{t('screen.res.addHint')}</p>
        </div></Level>
      </div>
    </Card>
  )
}

export function ScreenPage(): ReactNode {
  const [tab, setTab] = useSearchTab<'resolution' | 'picture'>('screen', ['resolution', 'picture'], 'picture')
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

  return (
    <div className="page">
      <PageHead title={t('screen.title')} sub={t('screen.sub')} />
      <Segmented label={t('screen.title')} value={tab} onChange={setTab} options={[{ value: 'resolution', label: t('screen.res.title') }, { value: 'picture', label: t('screen.filter.title') }]} />
      {error && (
        <EmptyState icon={Monitor} title={t('screen.loadFailed')}>
          {error}
        </EmptyState>
      )}
      {!error && !state && <Spinner label={t('screen.loading')} />}
      {state && tab === 'resolution' && (
        <div className="stack">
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
          <ResolutionCard state={state} setState={setState} />
          <StretchPresetsCard state={state} setState={setState} /> {/* pivottools: 4:3 / 5:4 / 16:10 in one click */}
        </div>
      )}
      <ResConfirmDialog onSettled={setState} /> {/* pivottools: keep the new resolution within 15 s or it goes back */}
      {colorError && <Notice tone="danger">{t('screen.color.loadFailed', { error: colorError })}</Notice>}
      {color && tab === 'picture' && (
        <div className="grid cols-2">
          {color.loadError && (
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
          <EyeCard state={color} setState={setColor} />
          <EyeHotkeyCard /> {/* pivottools: eye protection on/off key */}
          <VisionCard state={color} setState={setColor} /> {/* cbfilter */}
          <FilterCard state={color} setState={setColor} />
          <LooksCard state={color} setState={setColor} />
          <SlidersCard state={color} setState={setColor} />
          <ProfilesCard state={color} setState={setColor} />
        </div>
      )}
    </div>
  )
}
