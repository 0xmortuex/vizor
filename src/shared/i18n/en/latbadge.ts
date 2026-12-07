/** English texts of the "latbadge" area: the latency badges of the in-game overlay (src/shared/present-mode.ts). */
import type { AreaCatalog } from '../types'

export const latbadge = {
  // the overlay row
  'row.k': 'Present',
  'row.noData': 'no frames yet',
  'row.noDataLong': 'The present mode appears once the overlay shows FPS for the game.',
  // the modes (PresentMon's PresentMode column, grouped)
  'mode.independent-flip': 'Independent flip',
  'mode.legacy-flip': 'Hardware legacy flip',
  'mode.legacy-copy': 'Legacy copy',
  'mode.composed-flip': 'Composed flip',
  'mode.composed-copy': 'Copy (GDI)',
  'mode.composed-other': 'Composed',
  'mode.unknown': 'Unknown',
  // plain-language explanations
  'explain.independent-flip': 'The game hands its frames straight to the screen. Windows adds no extra delay. This is what you want.',
  'explain.legacy-flip': 'The game runs in exclusive fullscreen and owns the screen. Windows adds no extra delay.',
  'explain.legacy-copy': 'The game runs in an old exclusive fullscreen mode that copies each frame to the screen. Windows adds no compositing delay.',
  'explain.composed-flip':
    'Windows draws the game together with the desktop before it reaches the screen. This usually adds about one frame of delay. Borderless or fullscreen without other windows or overlays on top often lets the game switch to independent flip.',
  'explain.composed-copy':
    'Windows copies every frame before it reaches the screen. This adds delay. It often happens in windowed mode or with older games. Try fullscreen or borderless fullscreen.',
  'explain.composed-other': 'Windows composes the frames with the desktop before they reach the screen. This usually adds delay.',
  'explain.unknown': 'PresentMon could not tell how the frames reach the screen.',
  // the Overlay page
  'page.switch': 'Latency badges',
  'page.switchDesc':
    'Shows how the game’s frames reach the screen (the present mode), read from the same PresentMon capture as the FPS. Vizor only reads; nothing is injected into the game. On by default in Advanced, off in Basic.',
  'card.title': 'Latency badges',
  'card.now': 'Now: {mode}',
  'card.share': 'Used for {percent} of the last 2 seconds.',
  'card.off': 'The latency badges are off. Turn them on under “What it shows” to see the present mode here.',
  'card.none': 'No present mode yet. It appears once the overlay shows FPS for the game.',
  'card.reflexTitle': 'NVIDIA Reflex',
  'card.reflex':
    'Vizor does not show a Reflex badge. The PresentMon version Vizor ships (2.6.0) gives Reflex latency markers only in an older CSV format that Vizor does not use for FPS, so Vizor cannot tell reliably and does not guess.',
  'debug.raw': 'PresentMon value: {raw}',
  'debug.empty': '(empty)',
  'debug.detail': 'Group: {kind}. Frames in the 2-second window: {frames}.',
  // search
  'search.title': 'Latency badges',
  'search.kw': 'latency, present mode, flip, independent flip, composed, fullscreen, borderless, exclusive, input lag, delay, reflex, badge'
} as const satisfies AreaCatalog
