/** English texts of the "psound" area: the Audio page in the page layout (pages/Audio, 2.4.43). */
import type { AreaCatalog } from '../types'

export const psound = {
  pageSub: 'Your mic, your sounds, the voice changer and every app’s volume.',
  'mic.sec.voice': 'Your voice',
  'mic.sec.voiceSub': 'Pick a sound, then the devices it uses.',
  'mic.sec.ptt': 'Push to talk',
  'mic.sec.pttSub': 'Your mic stays muted everywhere until you hold a key.',
  'mic.sec.check': 'Check',
  'mic.sec.checkSub': 'Hear how you sound, and pick a preset per game.',
  'mic.sec.engine': 'Engine',
  'mic.sec.engineSub': 'Startup, import from Mic Boost and the engine file.',
  'sb.sec.sounds': 'Your sounds',
  'sb.sec.soundsSub': 'Sounds play into the call and in your headphones.',
  'sb.sec.overlay': 'In-game overlay',
  'sb.sec.overlaySub': 'Your pads on top of the game.',
  'mixer.nav': 'App volume groups',
  'mixer.view.volumes': 'Volumes',
  'mixer.view.volumesSub': 'Each app’s volume, and a rule per game.',
  'mixer.view.devices': 'Devices',
  'mixer.view.devicesSub': 'Send each app to its own output device.',
  'mixer.view.limiter': 'Limiter',
  'mixer.view.limiterSub': 'Turn down sudden loud sounds.',
  'mixer.view.eq': 'Equalizer',
  'mixer.view.eqSub': 'Game EQ presets and a correction for your headphones.',
  'mixer.view.crackle': 'Crackle',
  'mixer.view.crackleSub': 'Find the driver behind crackles and pops.',
  'vfx.sec.changer': 'Voice changer',
  'vfx.sec.changerSub': 'Effects on your mic through VB-Cable, and cleaner teammates.',
  'vfx.sec.tts': 'Text to speech',
  'vfx.sec.ttsSub': 'Type it, and the people in the call hear it.'
} as const satisfies AreaCatalog
