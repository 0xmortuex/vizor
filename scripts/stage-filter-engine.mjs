// Copies vizor-filter-engine.exe into engine-bundle/ so electron-builder can ship it as
// resources\engine\vizor-filter-engine.exe. Fails loudly when the file is missing or is not
// the build the Screen page was tested against (KNOWN_FILTER_ENGINE_SHA256), like stage-engine.mjs.
// The engine itself is a separate, private project and is never part of this repository.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = process.env.VIZOR_FILTER_ENGINE ?? path.join('C:/Claude code free', 'vizor-filter-engine', 'dist', 'vizor-filter-engine.exe')
const client = fs.readFileSync(path.join(root, 'src', 'main', 'screen', 'filter-engine.ts'), 'utf8')
const known = /KNOWN_FILTER_ENGINE_SHA256\s*=\s*'([0-9A-Fa-f]{64})'/.exec(client)?.[1]
if (!known) throw new Error('KNOWN_FILTER_ENGINE_SHA256 not found in src/main/screen/filter-engine.ts')
if (!fs.existsSync(source)) throw new Error(`vizor-filter-engine.exe not found at ${source}. Set VIZOR_FILTER_ENGINE to its path.`)
const bytes = fs.readFileSync(source)
const sha = createHash('sha256').update(bytes).digest('hex').toUpperCase()
if (sha !== known.toUpperCase()) throw new Error(`vizor-filter-engine.exe at ${source} has SHA-256 ${sha}, expected ${known.toUpperCase()}. Update KNOWN_FILTER_ENGINE_SHA256 only after re-testing the engine.`)
const dest = path.join(root, 'engine-bundle')
fs.mkdirSync(dest, { recursive: true })
fs.writeFileSync(path.join(dest, 'vizor-filter-engine.exe'), bytes)
console.log(`staged vizor-filter-engine.exe (${bytes.length} bytes, SHA-256 ${sha.slice(0, 12)}...)`)
