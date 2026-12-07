import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { VOICE_ENGINE_DIST } from '../src/main/voicefx/discovery'
import { VoiceFxEngine } from '../src/main/voicefx/engine'

// The real vizor-voice-engine.exe, when it is built on this PC: hello, the device list and the voice
// list only. No audio stream is opened and nothing is spoken.
const exe = process.env['VIZOR_VOICE_ENGINE'] ?? VOICE_ENGINE_DIST
describe.skipIf(process.platform !== 'win32' || !fs.existsSync(exe))('vizor-voice-engine.exe (real, no audio stream)', () => {
  it('answers hello, devices and voices over the line protocol', async () => {
    const logs: string[] = []
    const e = new VoiceFxEngine({ launch: () => ({ command: exe, args: [] }), log: (l) => logs.push(l) })
    try {
      await e.ensure()
      const devices = await e.refreshDevices()
      const voices = await e.refreshVoices()
      console.log(`engine ${e.status().version}: ${devices.inputs.length} inputs, ${devices.outputs.length} outputs, ${voices.length} voices`)
      expect(e.status().phase).toBe('ready')
      expect(Array.isArray(devices.outputs)).toBe(true)
      expect(e.protocolProblems).toBe(0)
      expect(e.status().running).toBe(false)
      // noise: engine 1.3.0 loads rnnoise.dll from inside the exe; turning it on needs no stream
      if (e.status().features.includes('noise')) {
        await e.set({ noise: true, noiseStrength: 60 })
        expect((await e.stats())?.noise).toMatchObject({ on: true, strength: 60, delayMs: 10 })
        await e.set({ noise: false })
      }
    } finally {
      expect(await e.shutdown()).toEqual([])
    }
  }, 90000)
})
