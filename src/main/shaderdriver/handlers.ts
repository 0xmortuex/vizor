/** The shaderdriver:* IPC handlers and their argument validation (merged into ipcArgSchemas by ipc-validation.ts). */
import { z } from 'zod'
import type { InvokeMap, ShaderDriverChannel } from '../../shared/ipc'
import type { ShaderDriverService } from './service'

export type ShaderDriverHandlers = {
  [C in ShaderDriverChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

export function createShaderDriverHandlers(s: ShaderDriverService): ShaderDriverHandlers {
  return {
    'shaderdriver:get': () => s.state(),
    'shaderdriver:dismiss': () => s.dismiss()
  }
}

const none = z.tuple([])

export const shaderdriverIpcArgSchemas: { [C in ShaderDriverChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'shaderdriver:get': none,
  'shaderdriver:dismiss': none
}
