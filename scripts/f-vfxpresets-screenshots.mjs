// Screenshots of the voice changer presets (Audio page, Voice changer tab) in safe mode.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 (the fake voice engine, no audio
//    device is opened) and a throwaway data folder, like scripts/foundation-screenshots.mjs.
//  - Basic (preset tiles, one preview playing), Advanced (effect sliders), Debug (protocol lines and delay),
//    a light theme and large HUD.
//  - Closes the app it started, by its PID.
// Run: node scripts/f-vfxpresets-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-vfxpresets-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root, '--disable-gpu'], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

const errors = []
try {
  const win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(e.message))
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 30000 })
  await sleep(2000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const openTab = async () => {
    await win.locator('.nav-item').filter({ hasText: /^Audio$/ }).click()
    await sleep(800)
    await win.locator('.audio-tabs').getByRole('button', { name: 'Voice changer', exact: true }).click()
    await win.locator('.vfx-presets').waitFor({ timeout: 20000 })
    await sleep(1200)
  }
  const scrollTo = async (selector) => {
    await win.locator(selector).first().scrollIntoViewIfNeeded()
    await sleep(400)
  }
  const shot = async (name) => {
    await sleep(500)
    if (errors.length) throw new Error(errors.join('\n'))
    await win.screenshot({ path: path.join(outDir, `f-vfxpresets-${name}.png`), animations: 'disabled' })
    console.log('saved', name)
  }

  await set({ theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await openTab()
  await scrollTo('.vfx-presets')
  await shot('basic')

  // choose Robot, then preview Chipmunk (the fake engine "plays" for a moment)
  await win.locator('.vfx-preset-pick', { hasText: 'Robot' }).click()
  await sleep(600)
  await win.getByRole('button', { name: 'Preview Chipmunk on your headphones' }).click()
  // the stand-in engine "plays" for 300 ms: capture while the Stop button shows
  await win.getByRole('button', { name: 'Stop the Chipmunk preview' }).waitFor({ timeout: 2000 })
  await win.screenshot({ path: path.join(outDir, 'f-vfxpresets-basic-preview.png'), animations: 'disabled' })
  console.log('saved basic-preview')

  await set({ uiLevel: 'advanced', uiDebug: false })
  await openTab()
  await scrollTo('[data-search-id="p.sound.audio.voicefx.audio.vfx.fx.title"]')
  await shot('advanced')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await openTab()
  await scrollTo('[data-search-id="audio.vfx.debug"]')
  await sleep(1500)
  await shot('debug')

  await set({ theme: 'light-blue', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false })
  await openTab()
  await scrollTo('.vfx-presets')
  await shot('light')

  await set({ theme: 'nvidia', uiStyle: 'hud', uiSize: 'large', uiLevel: 'basic' })
  await openTab()
  await scrollTo('.vfx-presets')
  await shot('hud-large')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
