import { Level } from '../../levels'
import { useState, type ReactNode } from 'react'
import { AudioWaveform, CircleHelp, Ear, Headphones, Keyboard, Mic, Music, Route, SlidersHorizontal, Volume2, WandSparkles, X, type LucideIcon } from 'lucide-react'
import { AUDIO_VIEWS, type AudioView } from '../../../../shared/audio-hub'
import type { DetailLevel } from '../../../../shared/levels'
import { invoke } from '../../api'
import { Button, Notice, Segmented, Spinner } from '../../components/ui'
import { CardGrid, HelpLine, Page, PageHeader, Section, SubNavViews, type SubView } from '../../components/ds' // psound
import { useSearchTab } from '../../search/tabs' // planc step 4
import { useApp } from '../../state'
import { useT } from '../../i18n'
import { MicEngineSection, MicMissingDeviceNotice, MicPanel, MicSystemNotice, useMicSnapshot } from '../Microphone' // micstart; psound: MicEngineSection
import '../Microphone.css'
import { Soundboard } from '../Sounds/Soundboard'
import { SoundpadPanel } from '../Sounds/SoundpadPanel'
import { useSounds } from '../Sounds/useSounds'
import { SbOverlayCard } from '../Sounds/SbOverlayCard' // sboverlay
import '../Sounds/sounds.css'
import './audio.css'
import { AudioGuide, guideDismissed, showGuideAgain } from './AudioGuide'
import { AudioStrip } from './AudioStrip'
import { HotkeysTab } from './Hotkeys'
import { GamePresetsCard, TestMicCard } from './MicTools'
import { MixerTab } from './MixerTab' // mixer
import { AppOutCard } from './AppOutCard' // appout
import { LimiterCard } from './LimiterCard' // limiter
import { FootEqCard } from '../footeq/FootEqCard' // footeq
import { DpcDocCard } from '../dpcdoc/DpcDocCard' // dpcdoc
import { HpEqCard } from '../hpeq/HpEqCard' // hpeq
import { RoutingTab } from './Routing'
import { VoiceFxTab } from './VoiceFx' // voicefx
import { DevWatchNotice } from '../DevWatch/DevWatchPanel' // devwatch
import { PttCard } from '../ptt/PttCard' // ptt
import { MicDocNotice } from '../micdoc/MicDocPanel' // micdoc

/**
 * Audio: your microphone and your soundboard in one place. The microphone engine (micboost) and the
 * sound player keep their own files and their own processes; this page is the one place that shows
 * both and the routing between them.
 */
export function AudioPage(): ReactNode {
  const { run } = useApp()
  const t = useT()
  const [view] = useSearchTab<AudioView>('audio', AUDIO_VIEWS, 'microphone') // planc step 4: the same store the side list reads
  const mic = useMicSnapshot()
  const sounds = useSounds()
  const [hideGuide, setHideGuide] = useState(guideDismissed())
  const [guideOpen, setGuideOpen] = useState(false)
  const [soundpad, setSoundpad] = useState(false)

  if (mic.loadError) {
    return (
      <Page>
        <PageHeader title={t('audio.page.title')} />
        <Notice tone="danger" title={t('audio.page.loadError')}>
          {mic.loadError}
        </Notice>
      </Page>
    )
  }
  if (!mic.snap || !sounds.snap) {
    return (
      <Page>
        <PageHeader title={t('audio.page.title')} />
        {sounds.loadError ? (
          <Notice tone="danger" title={t('audio.page.soundsLoadError')}>
            {sounds.loadError}
          </Notice>
        ) : (
          <Spinner label={t('audio.page.loading')} />
        )}
      </Page>
    )
  }
  const snap = mic.snap
  const ss = sounds.snap

  // planc step 4: what each view shows. Only the open view is mounted (as with the tabs before), so the voice
  // changer, the limiter and the mixer read and poll only while they are on screen.
  const content = (id: AudioView): ReactNode => {
    switch (id) {
      case 'microphone':
        return (
          <>
            <MicPanel snap={snap} run={run} />
            <PttCard /> {/* ptt: push to talk (its own section) */}
            <Section title={t('psound.mic.sec.check')} sub={t('psound.mic.sec.checkSub')}>
              <CardGrid columns={2}>
                <TestMicCard snap={snap} run={run} />
                <Level min="advanced"><GamePresetsCard snap={snap} run={run} /></Level>
              </CardGrid>
            </Section>
            <MicEngineSection snap={snap} run={run} />
          </>
        )
      case 'voicefx':
        return <VoiceFxTab run={run} micRunning={snap.status.running} />
      case 'soundboard':
        return (
          <>
            <Section
              title={t('psound.sb.sec.sounds')}
              sub={t('psound.sb.sec.soundsSub')}
              actions={
                <Segmented<'board' | 'soundpad'>
                  label={t('audio.page.soundboardSections')}
                  value={soundpad ? 'soundpad' : 'board'}
                  onChange={(v) => setSoundpad(v === 'soundpad')}
                  options={[
                    { value: 'board', label: t('audio.page.yourSounds') },
                    { value: 'soundpad', label: t('audio.page.soundpadBridge') }
                  ]}
                />
              }
            >
              <div className="lyt-stack">
                <div className="small muted stack tight">
                  <HelpLine text={t('audio.page.soundboardIntro')} title={t('psound.sb.sec.sounds')} />
                </div>
                {ss.safeMode && (
                  <Notice tone="info" title={t('audio.page.safeMode')}>
                    {t('audio.page.safeModeBody')}
                  </Notice>
                )}
                {soundpad ? <SoundpadPanel run={run} /> : <Soundboard snap={ss} onSnapshot={sounds.setSnap} run={run} />}
              </div>
            </Section>
            {!soundpad && (
              <Section title={t('psound.sb.sec.overlay')} sub={t('psound.sb.sec.overlaySub')}>
                <SbOverlayCard run={run} sounds={ss} /> {/* sboverlay: the in-game overlay of these pads */}
              </Section>
            )}
          </>
        )
      case 'volumes':
        return <div data-search-id="audio.mixer"><MixerTab run={run} /></div> // mixer
      case 'devices':
        return <AppOutCard run={run} /> // appout: each app's own device
      case 'limiter':
        return <LimiterCard run={run} /> // limiter
      case 'eq':
        return (
          <div className="lyt-stack">
            <FootEqCard /> {/* footeq: Game EQ through Equalizer APO */}
            <HpEqCard /> {/* hpeq: Headphone EQ by model (AutoEq) */}
          </div>
        )
      case 'crackle':
        return <div data-search-id="dpcdoc.audio"><DpcDocCard focus="audio" /></div> // dpcdoc: crackle doctor
      case 'routing':
        return <RoutingTab mic={snap} sounds={ss} onSounds={sounds.setSnap} run={run} />
      case 'hotkeys':
        return <div data-search-id="audio.hotkeys"><HotkeysTab sounds={ss} onSounds={sounds.setSnap} run={run} /></div>
    }
  }
  // Routing and Hotkeys are Advanced, but the open one stays listed below Advanced (an old link or the search opened it)
  const advanced = (id: AudioView): DetailLevel | undefined => (id === view ? undefined : 'advanced')
  const item = (id: AudioView, label: string, sub: string, icon: LucideIcon, min?: DetailLevel): SubView => ({ id, label, sub, icon, min, content: id === view ? content(id) : null })
  const views: SubView[] = [
    item('microphone', t('audio.tab.microphone'), t('psound.view.microphoneSub'), Mic),
    item('voicefx', t('audio.tab.voicefx'), t('psound.view.voicefxSub'), WandSparkles),
    item('soundboard', t('audio.tab.soundboard'), t('psound.view.soundboardSub'), Music),
    item('volumes', t('audio.tab.mixer'), t('psound.mixer.view.volumesSub'), Volume2),
    item('devices', t('psound.view.appDevices'), t('psound.mixer.view.devicesSub'), Headphones),
    item('limiter', t('psound.mixer.view.limiter'), t('psound.mixer.view.limiterSub'), Ear),
    item('eq', t('psound.mixer.view.eq'), t('psound.mixer.view.eqSub'), SlidersHorizontal),
    item('crackle', t('psound.mixer.view.crackle'), t('psound.mixer.view.crackleSub'), AudioWaveform),
    item('routing', t('audio.tab.routing'), t('psound.view.routingSub'), Route, advanced('routing')),
    item('hotkeys', t('audio.tab.hotkeys'), t('psound.view.hotkeysSub'), Keyboard, advanced('hotkeys'))
  ]

  return (
    <Page>
      <PageHeader
        title={t('audio.page.title')}
        description={t('psound.pageSub')}
        actions={
          hideGuide ? (
            <Button
              size="small"
              variant="ghost"
              icon={CircleHelp}
              onClick={() => {
                showGuideAgain()
                setHideGuide(false)
                setGuideOpen(true)
              }}
            >
              {t('audio.page.howItWorks')}
            </Button>
          ) : undefined
        }
      />

      <AudioStrip mic={snap} sounds={ss} run={run} />
      <div className="lyt-stack audio-notices">
        <MicDocNotice run={run} /> {/* micdoc: Windows will not open the mic for apps (or it stays silent); first, it blocks everything */}
        <MicSystemNotice snap={snap} run={run} />
        <MicMissingDeviceNotice snap={snap} run={run} /> {/* micstart: a chosen device missing at Start */}
        <DevWatchNotice run={run} /> {/* devwatch: a USB audio device that keeps disconnecting */}
        {ss.loadError && (
          <Notice tone="danger" title={t('audio.page.soundsFileError')}>
            {t('audio.page.soundsFileErrorBody', { error: ss.loadError })}
            <div style={{ marginTop: 8 }}>
              <Button size="small" variant="danger" onClick={() => void run(t('audio.page.startFreshRun'), () => invoke('sounds:resetBroken')).then((s) => s && sounds.setSnap(s))}>
                {t('audio.page.startFresh')}
              </Button>
            </div>
          </Notice>
        )}
        {sounds.problems.map((p) => (
          <Notice key={p.id} tone="danger" title={t('audio.page.problemTitle')} ownFix={false}>
            {p.message}
            <div style={{ marginTop: 6 }}>
              <Button size="small" variant="ghost" icon={X} onClick={() => sounds.dismissProblem(p.id)}>
                {t('common.dismiss')}
              </Button>
            </div>
          </Notice>
        ))}
        {!hideGuide && (
          <details className="audio-help" open={guideOpen} onToggle={(event) => setGuideOpen(event.currentTarget.open)}><summary>{t('audio.page.howItWorks')}</summary><AudioGuide run={run} onDismissed={() => setHideGuide(true)} /></details>
        )}
      </div>

      {/* planc step 4: one side list for every Audio group (Nav A); the chosen one is kept in search/tabs.ts */}
      <div className="audio-views">
        <SubNavViews page="audio" label={t('audio.page.sections')} views={views} initial="microphone" />
      </div>
    </Page>
  )
}
