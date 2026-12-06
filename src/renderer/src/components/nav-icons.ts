/** The lucide icon of every icon name in the navigation model (src/shared/nav.ts). */
import { Activity, AudioLines, BatteryMedium, Crosshair, Gamepad2, Gauge, HeartPulse, History, House, Library, Monitor, MonitorPlay, Play, Rocket, Settings, ShieldCheck, Stethoscope, SunMedium, Volume2, Wrench, Zap, type LucideIcon } from 'lucide-react'
import type { NavIconId } from '../../../shared/nav'

export const NAV_ICONS: Readonly<Record<NavIconId, LucideIcon>> = {
  home: House,
  games: Gamepad2,
  library: Library,
  boost: Rocket,
  network: Activity,
  bypass: ShieldCheck,
  screen: Monitor,
  overlay: Gauge,
  crosshair: Crosshair,
  gamma: SunMedium,
  audio: AudioLines,
  battery: BatteryMedium,
  doctor: Stethoscope,
  tools: Wrench,
  sessions: History,
  settings: Settings,
  'group-play': Play,
  'group-performance': Zap,
  'group-display': MonitorPlay,
  'group-sound': Volume2,
  'group-health': HeartPulse
}
