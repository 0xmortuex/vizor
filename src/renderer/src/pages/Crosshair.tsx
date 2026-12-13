import { Level, useLevel } from '../levels'
import { useEffect, useState, type ReactNode } from 'react'
import { Crosshair as CrosshairIcon, Eye, EyeOff, Gamepad2, Info, TriangleAlert } from 'lucide-react'
import { crosshairName, DEFAULT_CROSSHAIR_SPEC, findCrosshair } from '../../../shared/crosshair-presets'
import { crosshairRulesNote, exclusiveFullscreenNote } from '../../../shared/crosshair-native'
import type { CrosshairSpec } from '../../../shared/schemas'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { slug } from '../format'
import { AsyncButton, Button, Card, Notice } from '../components/ui'
import { More, Page, PageHeader, PageHero, Section } from '../components/ds' // pdisplay
import './pdisplay.css' // pdisplay
import { CrosshairGameChoice } from '../components/CrosshairGame'
import { Designer } from './crosshair/Designer'
import { PresetLibrary } from './crosshair/PresetLibrary'
import { NativeHelpers } from './crosshair/NativeHelpers'
import { CrosshairSettings } from './crosshair/CrosshairSettings'
import { BasicMaker } from './crosshair/BasicMaker' // xhairbasic
import { AdsHideCard } from './crosshair/AdsHide' // adshide

interface DesignerState {
  spec: CrosshairSpec
  name: string
  /** Id of the saved crosshair being edited; null = a new design. */
  editingId: string | null
}

// The design survives moving to another page and back (the page is rebuilt each time). Null until the page is first shown.
let remembered: DesignerState | null = null

export function CrosshairPage(): ReactNode {
  const t = useT()
  const { data, status, run } = useApp()
  const { allows } = useLevel() // xhairbasic
  const [state, setState] = useState<DesignerState>(() => remembered ?? { spec: DEFAULT_CROSSHAIR_SPEC, name: t('crosshair.myCrosshair'), editingId: null })
  const [loadedNote, setLoadedNote] = useState<string | null>(null)
  useEffect(() => {
    remembered = state
  }, [state])

  const editing = state.editingId ? (data.crosshairs.find((c) => c.id === state.editingId) ?? null) : null
  const dirty = editing ? JSON.stringify(editing.spec) !== JSON.stringify(state.spec) : false
  const xh = status.crosshair
  const previewing = xh.visible && xh.source === 'preview'

  // While the designer's design is on the screen, keep it in step with the edits.
  useEffect(() => {
    if (!previewing) return
    const timer = setTimeout(() => void run(t('crosshair.updateOnScreen'), () => invoke('crosshair:preview', state.spec)), 150)
    return () => clearTimeout(timer)
  }, [previewing, state.spec, run, t])

  const newId = (name: string): string => {
    const base = `user-${slug(name)}`.slice(0, 52)
    for (let i = 0; i < 50; i++) {
      const id = `${base}-${Math.random().toString(36).slice(2, 6)}`
      if (!data.crosshairs.some((c) => c.id === id)) return id
    }
    throw new Error(t('crosshair.noFreeId'))
  }

  const saveNew = async (): Promise<void> => {
    const name = state.name.trim()
    const id = newId(name)
    const r = await run(t('crosshair.saveAction'), () => invoke('crosshair:save', { id, name, spec: state.spec }), t('crosshair.savedNew', { name }))
    if (r) setState({ ...state, editingId: id, name })
  }
  const saveChanges = async (): Promise<void> => {
    if (!editing) return
    const name = state.name.trim()
    await run(t('crosshair.saveAction'), () => invoke('crosshair:save', { id: editing.id, name, spec: state.spec }), t('crosshair.saved', { name }))
  }

  const how = xh.displayHow === 'game-window' ? 'gameWindow' : xh.displayHow === 'primary' ? 'primary' : 'plain'
  const shown = { name: xh.presetName ?? '', display: xh.displayLabel ?? t('crosshair.aDisplay') }
  const showText = !xh.visible
    ? t('crosshair.hiddenText')
    : xh.gameName
      ? t(`crosshair.showingGame.${how}`, { ...shown, game: xh.gameName })
      : t(`crosshair.showing.${how}`, shown)

  // pdisplay: the page layout (docs/DESIGN.md "Page layout"): a hero with the state and Show/Hide (the
  // fullscreen and rules notes folded into it), then Design, Library, Games (Advanced) and Options.
  return (
    <Page className="pd-page">
      <PageHeader title={t('crosshair.title')} description={t('crosshair.lyt.sub')} />

      <PageHero
        label={t('crosshair.lyt.heroAria')}
        searchId="p.display.crosshair.crosshair.stateTitle"
        tone={xh.error ? 'danger' : xh.visible ? 'ok' : 'accent'}
        icon={CrosshairIcon}
        eyebrow={t('crosshair.lyt.eyebrow')}
        title={xh.visible ? t('crosshair.lyt.shown') : t('crosshair.lyt.hidden')}
        actions={
          <AsyncButton variant={xh.visible && xh.source !== 'preview' ? 'default' : 'primary'} icon={xh.visible ? EyeOff : Eye} onRun={() => run(t('crosshair.title'), () => invoke(xh.visible ? 'crosshair:hide' : 'crosshair:toggle'))}>
            {xh.visible ? t('crosshair.hide') : t('crosshair.showDefault')}
          </AsyncButton>
        }
      >
        <p role="status">{xh.visible ? showText : t('crosshair.lyt.hiddenLine')}</p>
        <More label={t('crosshair.fullscreenTitle')}>
          <div className="stack tight">
            <span>{exclusiveFullscreenNote(t)}</span>
            <span>
              <TriangleAlert size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {crosshairRulesNote(t)}
            </span>
          </div>
        </More>
      </PageHero>

      {xh.error && (
        <Notice tone="danger" title={t('crosshair.problemTitle')}>
          {xh.error}
        </Notice>
      )}
      {loadedNote && (
        <div className="notice ok" role="status">
          <Info size={18} aria-hidden="true" />
          <div className="notice-body">
            {loadedNote}
            <div className="row" style={{ marginTop: 6 }}>
              <Button size="small" variant="ghost" onClick={() => setLoadedNote(null)}>
                {t('common.dismiss')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <Section title={t('crosshair.lyt.sec.design')} sub={t('crosshair.lyt.sec.designSub')}>
        {/* xhairbasic: begin. Basic makes its own from a few choices; Advanced has the full designer instead */}
        {!allows('advanced') && (
          <BasicMaker
            newId={newId}
            previewOnScreen={previewing}
            onDraft={(spec, name) => setState({ spec, name, editingId: null })}
            onSaved={(id, name) => setState((s) => ({ ...s, name, editingId: id }))}
          />
        )}
        {/* xhairbasic: end */}

        {/* xhaircode: the detailed editor is Advanced; Basic picks from the library and pastes codes */}
        <Level min="advanced"><Designer
          spec={state.spec}
          onSpec={(spec) => setState({ ...state, spec })}
          name={state.name}
          onName={(name) => setState({ ...state, name })}
          editingName={editing?.name ?? null}
          dirty={dirty}
          previewOnScreen={previewing}
          onSave={() => void saveChanges()}
          onSaveNew={() => void saveNew()}
          onShow={() => void run(t('crosshair.showAction'), () => invoke('crosshair:preview', state.spec))}
          onHide={() => void run(t('crosshair.hide'), () => invoke('crosshair:hide'))}
        /></Level>

      </Section>

      <Section title={t('crosshair.lyt.sec.library')} sub={t('crosshair.lyt.sec.librarySub')}>
        <PresetLibrary
          current={{ name: state.name, spec: state.spec }}
          newId={newId}
          onEdit={(e) => {
            setState(e.stock ? { spec: e.spec, name: e.name.slice(0, 40), editingId: null } : { spec: e.spec, name: e.name, editingId: e.id })
            setLoadedNote(e.stock ? t('crosshair.loaded.stock', { name: e.name }) : t('crosshair.loaded.saved', { name: e.name }))
            document.getElementById('xh-style')?.scrollIntoView({ block: 'center' })
          }}
          onImported={(name, spec) => {
            setState({ spec, name: name.slice(0, 40), editingId: null })
            setLoadedNote(t('crosshair.loaded.imported', { name }))
            document.getElementById('xh-style')?.scrollIntoView({ block: 'center' })
          }}
          onShowShared={async (name, spec) => {
            // uxfix: the decoded crosshair becomes the page's design first; otherwise the sync above sends the old design ~150 ms later
            setState({ spec, name: name.slice(0, 40), editingId: null })
            setLoadedNote(t('crosshair.loaded.imported', { name }))
            await run(t('crosshair.showAction'), () => invoke('crosshair:preview', spec))
          }}
        />
      </Section>

      <Section min="advanced" title={t('crosshair.lyt.sec.games')} sub={t('crosshair.lyt.sec.gamesSub')}>
        <Level min="advanced"><NativeHelpers
          spec={state.spec}
          onImported={(name, spec) => {
            setState({ spec, name: name.slice(0, 40), editingId: null })
            setLoadedNote(t('crosshair.loaded.native', { name }))
          }}
        /></Level>

        <Card min="advanced" title={t('crosshair.perGame.title')} icon={Gamepad2} className="span-all" searchId="crosshair.perGame">
          {data.games.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              {t('crosshair.perGame.none')}
            </p>
          ) : (
            <div className="stack">
              <p className="small muted" style={{ margin: 0 }}>
                {t('crosshair.perGame.intro')}
              </p>
              {data.games.map((g) => {
                const c = g.crosshair ? findCrosshair(data.crosshairs, g.crosshair.presetId) : null
                return (
                  <details key={g.id} className="xh-gamerow">
                    <summary>
                      <span className="xh-gamerow-name">{g.name}</span>
                      <span className="small muted">
                        {g.crosshair
                          ? t(g.crosshair.show ? 'crosshair.perGame.shows' : 'crosshair.perGame.manual', { name: c ? crosshairName(c, t) : t('crosshair.deletedCrosshair') })
                          : t('crosshair.perGame.noCrosshair')}
                      </span>
                    </summary>
                    <CrosshairGameChoice game={g} />
                  </details>
                )
              })}
            </div>
          )}
        </Card>
      </Section>

      <Section title={t('crosshair.lyt.sec.options')} sub={t('crosshair.lyt.sec.optionsSub')}>
        <AdsHideCard /> {/* adshide */}
        <Level min="advanced"><CrosshairSettings /></Level>
      </Section>
    </Page>
  )
}

