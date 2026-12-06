/**
 * English texts of the "palette" area: the words the header search (components/SearchBar.tsx) finds each page by,
 * and the sentence plans it shows.
 * `keywords.*` are comma-separated search words. In another language the English keywords are searched as
 * well, so a translation lists the words people would type in that language.
 */
import type { AreaCatalog } from '../types'

export const palette = {
  reading: 'Reading your sentence...',
  'keywords.dashboard': 'home, ready, status',
  'keywords.games': 'add game, profiles',
  'keywords.library': 'presets, suggestions, catalog',
  'keywords.bypass': 'zapret, winws, unblock, discord, roblox',
  'keywords.boost': 'speed, close apps, priority, power plan, performance',
  'keywords.network': 'ping, dns, jitter, packet loss, latency, connection',
  'keywords.overlay': 'fps, frame rate, presentmon, stats',
  'keywords.crosshair': 'aim, reticle',
  'keywords.gamma': 'brightness, dark games, contrast',
  'keywords.audio': 'mic, microphone, voice, noise, input, sounds, soundpad, clips, hotkey sounds',
  'keywords.battery': 'headset, mouse, charge, charging, wireless, low battery',
  'keywords.screen': 'resolution, stretched, custom resolution, nvidia, eye protection, blue light, filter, vibrance, sharpen, vizor',
  'keywords.tools': 'clean, junk, disk, space, memory, launchers',
  'keywords.doctor': 'check, problems, backup, restore, diagnostics, fix',
  'keywords.sessions': 'history, play time, crash',
  'keywords.settings': 'theme, hotkeys, admin helper, zapret folder, simple, advanced, mode, language'
} as const satisfies AreaCatalog
