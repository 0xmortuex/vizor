/**
 * Where vizor-voice-engine.exe is. The engine is a separate program built from its own project
 * (it is not in this repository); the app only runs the file it finds, never downloads one.
 */
import path from 'node:path'
import { VOICEFX_ENGINE_EXE, type VoiceFxEngineLocation } from '../../shared/voicefx'

/** The build of vizor-voice-engine.exe this tab was written and tested against (scripts/stage-voice-engine.mjs checks it). */
export const KNOWN_VOICE_ENGINE_SHA256 = '40FD29C22B8E0279E62EE78AEB4080F289EBC5987DC752F7B684D65B61C9B19A' // mate: engine 1.5.0 (DeepFilterNet Strong, incoming teammate denoise)

/** Where the engine project builds the exe on the owner's PC. */
export const VOICE_ENGINE_DIST = path.win32.join('C:\\Claude code free', 'vizor-voice-engine', 'dist', VOICEFX_ENGINE_EXE)

/** setting -> <resources>\engine\vizor-voice-engine.exe -> the engine project's dist folder. First that exists wins. */
export function locateVoiceEngine(opts: { setting: string | null; resourcesDir: string; distPath?: string; exists: (p: string) => boolean }): VoiceFxEngineLocation {
  const candidates: { source: 'setting' | 'resources' | 'dist'; path: string }[] = []
  if (opts.setting && opts.setting.trim() !== '') candidates.push({ source: 'setting', path: opts.setting })
  candidates.push({ source: 'resources', path: path.join(opts.resourcesDir, 'engine', VOICEFX_ENGINE_EXE) })
  candidates.push({ source: 'dist', path: opts.distPath ?? VOICE_ENGINE_DIST })
  const tried = candidates.map((c) => ({ ...c, exists: opts.exists(c.path) }))
  const hit = tried.find((c) => c.exists)
  return { path: hit?.path ?? null, source: hit?.source ?? null, tried }
}
