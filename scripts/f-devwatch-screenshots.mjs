// Screenshots of the audio device watcher (devwatch): the notice on the Audio page, the Doctor card at each
// detail level, the "what will change" preview and the result with Undo.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like
//    scripts/foundation-screenshots.mjs. Safe mode uses a made-up headset and an in-memory power setting:
//    nothing on this PC is read or changed.
// Run: node scripts/f-devwatch-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-devwatch-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(1500)
  }
  const shot = async (name, opts = {}) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `f-devwatch-${name}.png`), ...opts })
    console.log('saved', name)
  }
  const showCard = async () => {
    await win.locator('[data-search-id="devwatch.doctor"]').scrollIntoViewIfNeeded()
    await sleep(400)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await nav('Audio')
  await shot('audio-basic')

  await nav('Doctor')
  await showCard()
  await shot('doctor-basic')

  await win.locator('[data-search-id="devwatch.doctor"] button', { hasText: 'Turn off USB power saving for this device' }).click()
  await win.waitForSelector('.devwatch-plan', { timeout: 20000 })
  await shot('preview')
  await win.locator('button', { hasText: 'Turn it off' }).click()
  await sleep(1500)
  await showCard()
  await shot('applied')

  await set({ uiLevel: 'advanced', uiDebug: false })
  await nav('Doctor')
  await showCard()
  await shot('doctor-advanced')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await nav('Doctor')
  await win.locator('.devwatch-raw').scrollIntoViewIfNeeded()
  await shot('doctor-debug')

  await set({ uiLevel: 'basic', uiDebug: false, language: 'tr' })
  await nav('Ses')
  await shot('audio-basic-tr')
} finally {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
