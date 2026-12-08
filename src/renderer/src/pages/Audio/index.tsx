import { Level, useLevel } from '../../levels'
import { useState, type ReactNode } from 'react'
import { CircleHelp, X } from 'lucide-react'
import { AUDIO_TABS, type AudioTab } from '../../../../shared/audio-hub'
import { invoke } from '../../api'
import { Button, Notice, PageHead, Segmented, Spinner } from '../../components/ui'
import { useApp } from '../../state'
import { useT } from '../../i18n'
import { MicMissingDeviceNotice, MicPanel, MicSystemNotice, useMicSnapshot } from '../Microphone' // micstart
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
      <div className="page">
        <PageHead title={t('audio.page.title')} />
        <Notice tone="danger" title={t('audio.page.loadError')}>
          {mic.loadError}
        </Notice>
      </div>
    )
  }
  if (!mic.snap || !sounds.snap) {
    return (
      <div className="page">
        <PageHead title={t('audio.page.title')} />
        {sounds.loadError ? (
          <Notice tone="danger" title={t('audio.page.soundsLoadError')}>
            {sounds.loadError}
          </Notice>
        ) : (
          <Spinner label={t('audio.page.loading')} />
        )}
      </div>
    )
  }
  const snap = mic.snap
  const ss = sounds.snap

  return (
    <div className="page">
      <PageHead
        title={t('audio.page.title')}
        sub={t('audio.page.sub')}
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
      <MicSystemNotice snap={snap} run={run} />
      <MicMissingDeviceNotice snap={snap} run={run} /> {/* micstart: a chosen device missing at Start */}
      <DevWatchNotice run={run} /> {/* devwatch: a USB audio device that keeps disconnecting */}
      <MicDocNotice run={run} /> {/* micdoc: Windows will not open the mic for apps (or it stays silent) */}

      {!hideGuide && (
        <div style={{ marginBottom: 16 }}>
          <details className="audio-help" open={guideOpen} onToggle={(event) => setGuideOpen(event.currentTarget.open)}><summary>{t('audio.page.howItWorks')}</summary><AudioGuide run={run} onDismissed={() => setHideGuide(true)} /></details>
        </div>
      )}

      {ss.loadError && (
        <div style={{ marginBottom: 16 }}>
          <Notice tone="danger" title={t('audio.page.soundsFileError')}>
            {t('audio.page.soundsFileErrorBody', { error: ss.loadError })}
            <div style={{ marginTop: 8 }}>
              <Button size="small" variant="danger" onClick={() => void run(t('audio.page.startFreshRun'), () => invoke('sounds:resetBroken')).then((s) => s && sounds.setSnap(s))}>
                {t('audio.page.startFresh')}
              </Button>
            </div>
          </Notice>
        </div>
      )}
      {sounds.problems.map((p) => (
        <div key={p.id} style={{ marginBottom: 12 }}>
          <Notice tone="danger" title={t('audio.page.problemTitle')}>
            {p.message}
            <div style={{ marginTop: 6 }}>
              <Button size="small" variant="ghost" icon={X} onClick={() => sounds.dismissProblem(p.id)}>
                {t('common.dismiss')}
              </Button>
            </div>
          </Notice>
        </div>
      ))}
      {ss.safeMode && (
        <div style={{ marginBottom: 16 }}>
          <Notice tone="info" title={t('audio.page.safeMode')}>
            {t('audio.page.safeModeBody')}
          </Notice>
        </div>
      )}

      <div className="audio-tabs">
        <Segmented<AudioTab> label={t('audio.page.sections')} value={audioTab} onChange={setAudioTab} options={AUDIO_TABS.filter((id) => allows('advanced') || !['routing', 'hotkeys'].includes(id) || id === audioTab).map((id) => ({ value: id, label: t(`audio.tab.${id}`) }))} />
      </div>

      {audioTab === 'microphone' && (
        <div className="stack" style={{ gap: 16 }}>
          <MicPanel snap={snap} run={run} />
          <PttCard /> {/* ptt: push to talk */}
          <div className="grid cols-2">
            <TestMicCard snap={snap} run={run} />
            <Level min="advanced"><GamePresetsCard snap={snap} run={run} /></Level>
          </div>
        </div>
      )}
      {audioTab === 'soundboard' && (
        <div className="stack" style={{ gap: 16 }}>
          <p className="small muted" style={{ margin: 0 }}>
            {t('audio.page.soundboardIntro')}
          </p>
          <Segmented<'board' | 'soundpad'>
            label={t('audio.page.soundboardSections')}
            value={soundpad ? 'soundpad' : 'board'}
            onChange={(v) => setSoundpad(v === 'soundpad')}
            options={[
              { value: 'board', label: t('audio.page.yourSounds') },
              { value: 'soundpad', label: t('audio.page.soundpadBridge') }
            ]}
          />
          {soundpad ? <SoundpadPanel run={run} /> : <Soundboard snap={ss} onSnapshot={sounds.setSnap} run={run} />}
          {!soundpad && <SbOverlayCard run={run} sounds={ss} />} {/* sboverlay: the in-game overlay of these pads */}
        </div>
      )}
      {audioTab === 'mixer' && <div data-search-id="audio.mixer"><MixerTab run={run} /></div>}
      {audioTab === 'mixer' && <div style={{ marginTop: 16 }}><AppOutCard run={run} /></div>} {/* appout: each app's own device */}
      {audioTab === 'mixer' && <div className="limiter-after-mixer"><LimiterCard run={run} /></div>} {/* limiter */}
      {audioTab === 'mixer' && <div style={{ marginTop: 16 }}><FootEqCard /></div>} {/* footeq: Game EQ through Equalizer APO */}
      {audioTab === 'mixer' && <div style={{ marginTop: 16 }}><HpEqCard /></div>} {/* hpeq: Headphone EQ by model (AutoEq) */}
      {audioTab === 'mixer' && <div style={{ marginTop: 16 }} data-search-id="dpcdoc.audio"><DpcDocCard focus="audio" /></div>} {/* dpcdoc: crackle doctor */}
      {audioTab === 'routing' && <RoutingTab mic={snap} sounds={ss} onSounds={sounds.setSnap} run={run} />}
      {audioTab === 'hotkeys' && <div data-search-id="audio.hotkeys"><HotkeysTab sounds={ss} onSounds={sounds.setSnap} run={run} /></div>}
      {audioTab === 'voicefx' && <VoiceFxTab run={run} micRunning={snap.status.running} />}
    </div>
  )
}
