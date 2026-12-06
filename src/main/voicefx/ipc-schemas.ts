/** Argument validation for the voicefx:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { acceleratorSchema } from '../../shared/schemas'
import { voiceFxPatchSchema, voiceFxPhraseSchema, voiceFxSpeakSchema } from '../../shared/voicefx'
import type { InvokeMap, VoiceFxChannel } from '../../shared/ipc'
import { voiceFxPresetIdSchema } from '../../shared/voicefx-effects' // vfxpresets

const none = z.tuple([])

export const voiceFxIpcArgSchemas: { [C in VoiceFxChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'voicefx:subscribe': z.tuple([z.boolean()]),
  'voicefx:start': none,
  'voicefx:stop': none,
  'voicefx:set': z.tuple([voiceFxPatchSchema]),
  'voicefx:monitor': z.tuple([z.boolean()]),
  'voicefx:refreshDevices': none,
  'voicefx:refreshVoices': none,
  'voicefx:speak': z.tuple([voiceFxSpeakSchema]),
  'voicefx:stopSpeaking': none,
  'voicefx:addPhrase': z.tuple([voiceFxPhraseSchema]),
  'voicefx:removePhrase': z.tuple([z.string().min(1).max(500)]),
  'voicefx:setHotkey': z.tuple([acceleratorSchema.nullable()]),
  'voicefx:resetBroken': none,
  // vfxpresets: begin
  'voicefx:preset': z.tuple([voiceFxPresetIdSchema]),
  'voicefx:preview': z.tuple([voiceFxPresetIdSchema]),
  'voicefx:stopPreview': none,
  'voicefx:debug': none
  // vfxpresets: end
}
