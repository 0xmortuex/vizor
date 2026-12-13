import { Level, useLevel } from '../../levels'
import { useState, type ReactNode } from 'react'
import { AudioWaveform, CircleHelp, Ear, Headphones, SlidersHorizontal, Volume2, X } from 'lucide-react'
import { AUDIO_TABS, type AudioTab } from '../../../../shared/audio-hub'
import { invoke } from '../../api'
import { Button, Notice, Segmented, Spinner } from '../../components/ui'
import { CardGrid, HelpLine, Page, PageHeader, Section, SubNavViews, type SubView } from '../../components/ds' // psound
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
  const { run, audioTab, setAudioTab } = useApp()
  const t = useT()
  const { allows } = useLevel()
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

  // psound: App volumes in groups (sub-navigation), so the many cards are not one long stack
  const mixerViews: SubView[] = [
    { id: 'volumes', label: t('psound.mixer.view.volumes'), sub: t('psound.mixer.view.volumesSub'), icon: Volume2, content: <div data-search-id="audio.mixer"><MixerTab run={run} /></div> },
    { id: 'devices', label: t('psound.mixer.view.devices'), sub: t('psound.mixer.view.devicesSub'), icon: Headphones, content: <AppOutCard run={run} /> }, // appout: each app's own device
    { id: 'limiter', label: t('psound.mixer.view.limiter'), sub: t('psound.mixer.view.limiterSub'), icon: Ear, content: <LimiterCard run={run} /> }, // limiter
    {
      id: 'eq',
      label: t('psound.mixer.view.eq'),
      sub: t('psound.mixer.view.eqSub'),
      icon: SlidersHorizontal,
      content: (
        <div className="lyt-stack">
          <FootEqCard /> {/* footeq: Game EQ through Equalizer APO */}
          <HpEqCard /> {/* hpeq: Headphone EQ by model (AutoEq) */}
        </div>
      )
    },
    { id: 'crackle', label: t('psound.mixer.view.crackle'), sub: t('psound.mixer.view.crackleSub'), icon: AudioWaveform, content: <div data-search-id="dpcdoc.audio"><DpcDocCard focus="audio" /></div> } // dpcdoc: crackle doctor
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
          <Notice key={p.id} tone="danger" title={t('audio.page.problemTitle')}>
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

      <div className="audio-tabs">
        <Segmented<AudioTab> label={t('audio.page.sections')} value={audioTab} onChange={setAudioTab} options={AUDIO_TABS.filter((id) => allows('advanced') || !['routing', 'hotkeys'].includes(id) || id === audioTab).map((id) => ({ value: id, label: t(`audio.tab.${id}`) }))} />
      </div>

      {audioTab === 'microphone' && (
        <>
          <MicPanel snap={snap} run={run} />
          <Section title={t('psound.mic.sec.ptt')} sub={t('psound.mic.sec.pttSub')}>
            <PttCard /> {/* ptt: push to talk */}
          </Section>
          <Section title={t('psound.mic.sec.check')} sub={t('psound.mic.sec.checkSub')}>
            <CardGrid columns={2}>
              <TestMicCard snap={snap} run={run} />
              <Level min="advanced"><GamePresetsCard snap={snap} run={run} /></Level>
            </CardGrid>
          </Section>
          <MicEngineSection snap={snap} run={run} />
        </>
      )}
      {audioTab === 'soundboard' && (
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
      )}
      {audioTab === 'mixer' && <SubNavViews page="audio" label={t('psound.mixer.nav')} views={mixerViews} initial="volumes" />}
      {audioTab === 'routing' && <RoutingTab mic={snap} sounds={ss} onSounds={sounds.setSnap} run={run} />}
      {audioTab === 'hotkeys' && <div data-search-id="audio.hotkeys"><HotkeysTab sounds={ss} onSounds={sounds.setSnap} run={run} /></div>}
      {audioTab === 'voicefx' && <VoiceFxTab run={run} micRunning={snap.status.running} />}
    </Page>
  )
}
