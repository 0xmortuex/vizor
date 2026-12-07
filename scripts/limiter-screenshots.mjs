// limiter: screenshots of the loudness limiter on the Audio page's App volumes tab (dark, light, Turkish, off, Advanced + Debug).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/dlpause-screenshots.mjs. Safe mode uses sample apps in memory (one of them "loud").
//  - Closes the app it started, by its PID.
// Run: node scripts/limiter-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-limiter-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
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

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1800 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const openTab = async (tabText) => {
    await win.locator('.nav-item', { hasText: 'Audio' }).first().click()
    await sleep(1500)
    await win.locator('.audio-tabs button', { hasText: tabText }).first().click()
    await sleep(2500)
  }
  const shot = async (name) => {
    const card = win.locator('[data-search-id="limiter.card"]')
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await sleep(900)
    await card.screenshot({ path: path.join(outDir, `limiter-${name}.png`) })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openTab('App volumes')
  await shot('off')
  await win.evaluate(() => globalThis.vizor.invoke('limiter:set', { enabled: true }))
  await sleep(1500)
  await shot('dark')
  await set({ theme: 'light' })
  await shot('light')
  await set({ language: 'tr', theme: 'dark' })
  await sleep(1500)
  await shot('tr')
  await set({ language: 'en', uiLevel: 'advanced', uiDebug: true })
  await win.evaluate(() => globalThis.vizor.invoke('limiter:set', { capEnabled: true, capPercent: 50, apps: 'chosen', chosen: ['cs2.exe'] }))
  await sleep(2500)
  for (const d of await win.locator('.limiter-debug').all()) await d.evaluate((el) => (el.open = true))
  await shot('advanced-debug')
  await set({ uiLevel: 'basic', uiDebug: false })
  await win.evaluate(() => globalThis.vizor.invoke('limiter:set', { enabled: false, capEnabled: false }))
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
