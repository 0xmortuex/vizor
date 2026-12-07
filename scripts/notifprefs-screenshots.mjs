// notifprefs: screenshots of Settings > Notifications (dark, light, Turkish, Debug).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Settings are changed through settings:update, the live path.
//  - Two kinds are turned off (the anti-cheat warning, so its "you won't be told" line shows, and the recap).
//  - Closes the app it started, by its PID.
// Run: node scripts/notifprefs-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-notifprefs-'))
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
  await win.setViewportSize({ width: 1440, height: 1700 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.gcc.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const shot = async (name) => {
    const card = win.locator('[data-search-id="notifprefs.card"]')
    // centred in a tall window, so the sticky header does not cover the card's title
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await sleep(600)
    const box = await card.boundingBox()
    await win.screenshot({ path: path.join(outDir, `notifprefs-${name}.png`), clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark', notices: { all: true, off: ['gate', 'recap'] } })
  await win.locator('.nav-item', { hasText: 'Settings' }).first().click()
  await sleep(1200)
  await shot('dark')
  await set({ theme: 'light' })
  await shot('light')
  await set({ language: 'tr', theme: 'dark' })
  await shot('tr')
  await set({ language: 'en', notices: { all: false, off: ['gate', 'recap'] } })
  await shot('all-off')
  await set({ uiLevel: 'advanced', uiDebug: true, notices: { all: true, off: ['gate', 'recap'] } })
  await shot('debug')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
