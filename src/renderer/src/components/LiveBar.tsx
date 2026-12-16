/**
 * planc: the live bar (docs/vizor-plan-c.md section 3). One row above every page: the game, FPS, microphone,
 * bypass and the last Doctor result, each a button that opens its page. A plain labelled region with no
 * aria-live (an FPS number and a meter would flood a screen reader); each button's name carries its state.
 * Every state comes from typed fields (src/shared/livebar.ts), never from text.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MemoryStick, Mic, MicOff, type LucideIcon } from 'lucide-react'
import { bypassTone, doctorTone, effectiveLiveBar, meterOn, micTone, showFps, type LiveBarMode, type LiveTone } from '../../../shared/livebar'
import { dbToFraction, type MicSnapshot } from '../../../shared/mic'
import type { VramReading } from '../../../shared/vram' // vram
import { errorMessage, invoke, on } from '../api'
import { useDoctorLast } from '../hooks'
import { useI18n } from '../i18n'
import { useMicMeters } from '../mic-meters'
import { usePageVisible, useWindowShown } from '../snow/SnowLayer'
import { useApp } from '../state'
import { NAV_ICONS } from './nav-icons'
import './livebar.css'

function Chip({ icon: Icon, tone, name, label, sub, mode, onClick, children }: { icon: LucideIcon; tone: LiveTone; name: string; label: string; sub?: string; mode: LiveBarMode; onClick: () => void; children?: ReactNode }): ReactNode {
  return (
    <button type="button" className="live-chip" data-tone={tone} aria-label={name} title={mode === 'compact' ? name : undefined} onClick={onClick}>
      <span className="live-chip-icon" aria-hidden="true">
        <Icon size={16} />
        {mode === 'compact' && <span className="live-dot" />}
      </span>
      {mode === 'full' && (
        <span className="live-chip-text" aria-hidden="true">
          <span className="live-chip-label">{label}</span>
          {sub && <span className="live-chip-sub">{sub}</span>}
        </span>
      )}
      {children}
    </button>
  )
}

/** The microphone's state, pushed on mic:state. Reads the snapshot only: never subscribes to meters or warms the engine. */
function useMicStatus(): { status: MicSnapshot['status'] | null; error: string | null } {
  const [snap, setSnap] = useState<MicSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const off = on('mic:state', (s) => alive && setSnap(s))
    invoke('mic:snapshot').then(
      (s) => alive && setSnap((cur) => cur ?? s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    return () => {
      alive = false
      off()
    }
  }, [])
  return { status: snap?.status ?? null, error }
}

/** The decorative level bar inside the mic chip; written through a CSS variable so only this span changes. */
function ChipMeter(): ReactNode {
  const ref = useRef<HTMLSpanElement>(null)
  useMicMeters((m) => ref.current?.style.setProperty('--level', `${dbToFraction(m.mic_db) * 100}%`))
  return <span ref={ref} className="live-meter" aria-hidden="true" />
}

/** The FPS of the last overlay push; subscribed only while this chip is shown. */
function useFps(): number | null {
  const [fps, setFps] = useState<number | null>(null)
  useEffect(() => on('overlay:metrics', (m) => setFps(m.fps.value)), [])
  return fps
}

function FpsChip({ mode, unavailable }: { mode: LiveBarMode; unavailable: boolean }): ReactNode {
  const { t, fmt } = useI18n()
  const { go } = useApp()
  const fps = useFps()
  const text = unavailable || fps === null ? t('layout.live.fpsUnavailable') : fmt.number(fps, { maximumFractionDigits: 0 })
  const name = t('layout.live.fps', { fps: text })
  return <Chip icon={NAV_ICONS.overlay} tone={unavailable ? 'warn' : 'ok'} mode={mode} name={name} label={name} onClick={() => go('overlay')} />
}

// vram: begin
/** The reading while graphics memory has been full for 30 s (main sends it on vram:live), else null. */
function useVramLive(): VramReading | null {
  const [live, setLive] = useState<VramReading | null>(null)
  useEffect(() => on('vram:live', setLive), [])
  return live
}

function VramChip({ mode, live }: { mode: LiveBarMode; live: VramReading }): ReactNode {
  const { t, fmt } = useI18n()
  const { go } = useApp()
  const gb = (n: number): string => fmt.number(n / 2 ** 30, { maximumFractionDigits: 1 })
  const name = t('layout.live.vram', { used: gb(live.usedBytes), total: gb(live.totalBytes) })
  return <Chip icon={MemoryStick} tone="warn" mode={mode} name={name} label={name} onClick={() => go('sessions')} />
}
// vram: end

export function LiveBar(): ReactNode {
  const { data, status, go } = useApp()
  const { t, fmt } = useI18n()
  const mode = effectiveLiveBar(data.settings)
  const pageVisible = usePageVisible()
  const windowShown = useWindowShown()
  const mic = useMicStatus()
  const doctor = useDoctorLast()
  const vram = useVramLive() // vram
  if (mode === 'hidden') return null

  const game = status.runningGames[0]
  const gameRunning = game !== undefined

  const micRunning = mic.status?.running ?? false
  const micT: LiveTone = mic.error ? 'warn' : mic.status ? micTone(mic.status) : 'off'
  const micLabel = mic.error ?? (mic.status?.phase === 'failed' ? t('audio.strip.failed') : micRunning ? t('audio.strip.on') : t('audio.strip.off'))

  const bypass = status.bypass
  const bypassState = t(`common.bypass.${bypass.state}`)
  const profile = bypass.profileId ? data.bypassProfiles.find((p) => p.id === bypass.profileId) : undefined

  const dTone = doctorTone(doctor.last)
  const counts = doctor.last?.counts
  const doctorLabel = doctor.error
    ? t('layout.live.error', { error: doctor.error })
    : !counts
      ? t('layout.live.doctorNever')
      : counts.fail > 0
        ? t('doctor.page.failed', { count: counts.fail })
        : counts.warn > 0
          ? t('doctor.page.toLook', { count: counts.warn })
          : t('doctor.page.passed', { count: counts.pass })
  const doctorSub = doctor.last ? t('layout.live.doctorAt', { time: fmt.date(new Date(doctor.last.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : undefined

  return (
    <section className="live-bar" data-mode={mode} aria-label={t('layout.live.label')}>
      <Chip
        icon={NAV_ICONS.games}
        tone={gameRunning ? 'ok' : 'off'}
        mode={mode}
        name={gameRunning ? t('layout.live.game', { game: game.name }) : t('ui.nav.noGame')}
        label={gameRunning ? game.name : t('ui.nav.noGame')}
        sub={gameRunning ? t('ui.nav.running') : undefined}
        onClick={() => go('games', game?.gameId)}
      />
      {showFps(mode, gameRunning, status.overlay.visible) && <FpsChip mode={mode} unavailable={status.overlay.fps === 'unavailable'} />}
      {gameRunning && vram && <VramChip mode={mode} live={vram} />} {/* vram */}
      <Chip icon={micRunning ? Mic : MicOff} tone={micT} mode={mode} name={micLabel} label={micLabel} onClick={() => go('audio')}>
        {meterOn({ mode, micRunning, gameRunning, pageVisible, windowShown }) && <ChipMeter />}
      </Chip>
      <Chip
        icon={NAV_ICONS.bypass}
        tone={bypassTone(bypass.state)}
        mode={mode}
        name={t('layout.live.bypass', { state: bypassState })}
        label={t('layout.live.bypass', { state: bypassState })}
        sub={profile && bypass.state !== 'stopped' ? profile.name : undefined}
        onClick={() => go('bypass')}
      />
      <span className="live-spacer" />
      <Chip icon={NAV_ICONS.doctor} tone={doctor.error ? 'danger' : (dTone ?? 'off')} mode={mode} name={counts && !doctor.error ? t('layout.live.doctor', { state: doctorLabel }) : doctorLabel} label={doctorLabel} sub={doctorSub} onClick={() => go('doctor')} />
    </section>
  )
}
