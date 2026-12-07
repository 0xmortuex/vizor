// dnd: screenshots of "Quiet while I play" in Settings > Notifications (dark, light, Turkish).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Settings are changed through settings:update, the live path.
//  - Closes the app it started, by its PID.
// Run: node scripts/dnd-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-dnd-'))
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
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const shot = async (name) => {
    const card = win.locator('[data-search-id="notifprefs.card"]')
    const quiet = win.locator('.notifprefs-quiet')
    // centred in a tall window, so the sticky header does not cover the card's title
    await quiet.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await sleep(600)
    const c = await card.boundingBox()
    const q = await quiet.boundingBox()
    // the card from its title down to the end of the "While you play" part
    await win.screenshot({ path: path.join(outDir, `dnd-${name}.png`), clip: { x: c.x - 8, y: c.y - 8, width: c.width + 16, height: q.y + q.height - c.y + 24 } })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark', quietPlay: true })
  await win.locator('.nav-item', { hasText: 'Settings' }).first().click()
  await sleep(1200)
  await shot('dark')
  await set({ theme: 'light' })
  await shot('light')
  await set({ language: 'tr', theme: 'dark' })
  await shot('tr')
  await set({ language: 'en', quietPlay: false })
  await shot('off')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
