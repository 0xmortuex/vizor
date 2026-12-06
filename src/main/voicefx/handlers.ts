/** The voicefx:* IPC handlers. Thin: the validated arguments go straight to the service. */
import type { InvokeMap, VoiceFxChannel } from '../../shared/ipc'
import type { VoiceFxService } from './service'

export type VoiceFxHandlers = {
  [C in VoiceFxChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createVoiceFxHandlers(s: VoiceFxService): VoiceFxHandlers {
  return {
    'voicefx:subscribe': (on) => s.subscribe(on),
    'voicefx:start': () => s.start(),
    'voicefx:stop': () => s.stop(),
    'voicefx:set': (patch) => s.set(patch),
    'voicefx:monitor': (on) => s.monitor(on),
    'voicefx:refreshDevices': () => s.refreshDevices(),
    'voicefx:refreshVoices': () => s.refreshVoices(),
    'voicefx:speak': (text) => s.speak(text),
    'voicefx:stopSpeaking': () => s.stopSpeaking(),
    'voicefx:addPhrase': (text) => s.addPhrase(text),
    'voicefx:removePhrase': (text) => s.removePhrase(text),
    'voicefx:setHotkey': (accelerator) => s.setHotkey(accelerator),
    'voicefx:resetBroken': () => s.resetBroken(),
    // vfxpresets: begin
    'voicefx:preset': (id) => s.setPreset(id),
    'voicefx:preview': (id) => s.preview(id),
    'voicefx:stopPreview': () => s.stopPreview(),
    'voicefx:debug': () => s.debug()
    // vfxpresets: end
  }
}
