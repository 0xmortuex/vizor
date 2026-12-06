// Copies vizor-voice-engine.exe into engine-bundle/ so electron-builder can ship it as
// resources\engine\vizor-voice-engine.exe. Fails loudly when the file is missing or is not
// the build the Voice changer tab was tested against (KNOWN_VOICE_ENGINE_SHA256).
// The engine is built in its own project (vizor-voice-engine, not part of this repository).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = process.env.VIZOR_VOICE_ENGINE ?? path.win32.join('C:\\Claude code free', 'vizor-voice-engine', 'dist', 'vizor-voice-engine.exe')
const discovery = fs.readFileSync(path.join(root, 'src', 'main', 'voicefx', 'discovery.ts'), 'utf8')
const known = /KNOWN_VOICE_ENGINE_SHA256\s*=\s*'([0-9A-Fa-f]{64})'/.exec(discovery)?.[1]
if (!known) throw new Error('KNOWN_VOICE_ENGINE_SHA256 not found in src/main/voicefx/discovery.ts')
if (!fs.existsSync(source)) throw new Error(`vizor-voice-engine.exe not found at ${source}. Set VIZOR_VOICE_ENGINE to its path.`)
const bytes = fs.readFileSync(source)
const sha = createHash('sha256').update(bytes).digest('hex').toUpperCase()
if (sha !== known.toUpperCase()) throw new Error(`vizor-voice-engine.exe at ${source} has SHA-256 ${sha}, expected ${known.toUpperCase()}. Update KNOWN_VOICE_ENGINE_SHA256 only after re-testing the engine.`)
const dest = path.join(root, 'engine-bundle')
fs.mkdirSync(dest, { recursive: true })
fs.writeFileSync(path.join(dest, 'vizor-voice-engine.exe'), bytes)
console.log(`staged vizor-voice-engine.exe (${bytes.length} bytes, SHA-256 ${sha.slice(0, 12)}...)`)
