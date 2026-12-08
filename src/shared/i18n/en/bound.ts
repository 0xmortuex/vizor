/** English texts of the "bound" area: the CPU-/GPU-limited badge of the overlay and the recap's limit timeline and stutter score (src/shared/bound.ts). */
import type { AreaCatalog } from '../types'

export const bound = {
  // the overlay row
  'row.k': 'Limit',
  'state.cpu': 'CPU-limited',
  'state.gpu': 'GPU-limited',
  'state.balanced': 'Balanced',
  'state.cap': 'FPS cap',
  'explain.cpu': 'The graphics card waits for the processor on each frame. Lower CPU-heavy settings (view distance, crowd density, physics) or close background apps. A faster graphics card would not raise the FPS.',
  'explain.gpu': 'The graphics card is busy for almost the whole frame. Lower the resolution, render scale or heavy effects (shadows, ray tracing), or turn on DLSS/FSR. A faster processor would not raise the FPS.',
  'explain.balanced': 'Neither the processor nor the graphics card clearly holds the game back right now.',
  'explain.cap': 'A frame limiter or V-Sync holds the frame rate: the processor and the graphics card both have time to spare. Raise or remove the cap if you want more FPS.',
  // the Overlay page
  'page.switch': 'CPU / GPU limit badge',
  'page.switchDesc':
    'Shows whether the processor or the graphics card limits the FPS, or a frame cap. Read from the same PresentMon capture as the FPS (how long the graphics card was busy on each frame). Nothing is injected into the game. On by default in Advanced, off in Basic.',
  'card.title': 'What limits your FPS',
  'card.now': 'Now: {state}',
  'card.gpuShare': 'The graphics card was busy {percent} of each frame over the last 2 seconds.',
  'card.cpuShare': 'The game’s CPU work took {percent} of each frame.',
  'card.off': 'The badge is off. Turn on “CPU / GPU limit badge” under “What it shows” to see it here.',
  'card.none': 'Nothing yet. The badge appears once the overlay shows FPS for a game.',
  'card.collecting': 'Reading the first frames…',
  'card.unsupported':
    'PresentMon does not report how long the graphics card was busy on each frame for this game, so Vizor cannot tell what limits the FPS. Nothing is shown rather than a guess.',
  'card.how':
    'How it is decided: when the graphics card is busy at least 90% of each frame, it sets the pace (GPU-limited). When it idles more than a quarter of each frame, the processor sets the pace (CPU-limited), unless the frame times are flat at a cap or the processor waits too (FPS cap). In between is balanced. The badge changes only after a new state has held for about 2 seconds.',
  'debug.raw': 'GPU busy share {gpu}, CPU busy share {cpu}, {fps} FPS, {frames} frames in the 2-second window.',
  'debug.na': 'not reported',
  // the recap
  'recap.title': 'What limited your FPS',
  'recap.stripAria': 'Timeline of the session, from start to end: {summary}',
  'recap.share': '{state} {percent}',
  'recap.runTitle': '{state}, minute {from} to {to}',
  'recap.noReading': 'No reading',
  'recap.verdict.mostly-cpu': 'Mostly CPU-limited: lower CPU-heavy settings like view distance or crowd density, or close background apps. A faster graphics card would not help.',
  'recap.verdict.mostly-gpu': 'Mostly GPU-limited: lower the resolution, render scale or heavy effects like shadows and ray tracing, or turn on DLSS/FSR. A faster processor would not help.',
  'recap.verdict.mostly-cap': 'Mostly held by a frame cap or V-Sync: your PC had time to spare. Raise the cap if you want more FPS.',
  'recap.verdict.mostly-balanced': 'Mostly balanced: neither the processor nor the graphics card clearly held the game back.',
  'recap.verdict.mixed': 'It changed during the game: no single part limited the FPS most of the time.',
  'recap.verdict.too-short': 'Too little was recorded to tell what limited the FPS (it needs at least a minute of frames).',
  'recap.verdict.no-gpu-busy': 'PresentMon did not report how long the graphics card was busy, so Vizor could not tell what limited the FPS.',
  'recap.verdict.no-frames': 'No frames were recorded in this game, so there is nothing to tell. The overlay’s FPS capture records them.',
  'recap.stutter.title': 'Stutter score',
  'recap.stutter.value': '{score} / 100',
  'recap.stutter.first': 'The first stutter score for this game. The next games are compared with it.',
  'recap.stutter.compare': 'Smoother than {n} of your last {of} sessions of this game.',
  'recap.stutter.compareOneBetter': 'Smoother than your last session of this game.',
  'recap.stutter.compareOneNot': 'Not smoother than your last session of this game.',
  'recap.stutter.missing.too-short': 'No stutter score: the game needs at least a minute and 1000 frames.',
  'recap.stutter.missing.no-lows': 'No stutter score: the session has no 1% low.',
  'recap.stutter.missing.no-frames': 'No stutter score: no frames were recorded.',
  'recap.stutter.detail': '{perMin} stutters per minute. 1% low at {ratio} of the average FPS.',
  'recap.stutter.how':
    'How it is counted: a stutter is a frame that took more than twice the usual frame time (the median of the 120 frames before it) and at least 4 ms more. Each stutter per minute costs 3 points (up to 60). A 1% low below 90% of the average FPS costs up to 40 points (all 40 at 30% or less). 100 is perfectly smooth.',
  'recap.spark.title': 'Stutter score, last sessions',
  'recap.spark.aria': 'Stutter scores of the last sessions of this game, oldest first: {list}. This session: {score}.',
  'recap.spark.this': 'This session',
  'recap.debug': 'Seconds: CPU {cpu}, GPU {gpu}, balanced {balanced}, cap {cap}, no reading {none}. GPU busy: {gpuBusy}. Strip: {strip}',
  // search
  'search.badge': 'CPU / GPU limit badge',
  'search.card': 'What limits your FPS',
  'search.recap': 'Game recap: what limited your FPS, stutter score',
  'search.kw': 'cpu bound, gpu bound, cpu limited, gpu limited, bottleneck, limit, frame cap, v-sync, vsync, stutter, stutter score, smooth, gpu busy, presentmon'
} as const satisfies AreaCatalog
