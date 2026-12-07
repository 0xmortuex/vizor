/** Argument validation for the profiles:* IPC channels (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import { profileSettingsSchema } from '../../shared/profiles'
import type { InvokeMap, ProfilesChannel } from '../../shared/ipc'

const none = z.tuple([])

export const profilesIpcArgSchemas: { [C in ProfilesChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'profiles:get': none,
  'profiles:set': z.tuple([z.string().min(1).max(80), profileSettingsSchema]),
  'profiles:retry': none,
  'profiles:clearLog': none,
  'profiles:resetBroken': none,
  'profiles:outputDevices': none // profaudio
}
