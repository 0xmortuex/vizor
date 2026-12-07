// ptt: screenshots of push to talk on the Audio page, Microphone tab (dark, light, Turkish, Advanced + Debug, off).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Safe mode uses in-memory recording devices; the key is not read.
//  - Closes the app it started, by its PID.
// Run: node scripts/ptt-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-ptt-'))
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
  const shot = async (name) => {
    const card = win.locator('[data-search-id="ptt.card"]')
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await sleep(700)
    await card.screenshot({ path: path.join(outDir, `ptt-${name}.png`) })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await win.evaluate(() => globalThis.vizor.invoke('ptt:set', { enabled: true }))
  await win.locator('.nav-item', { hasText: 'Audio' }).first().click()
  await sleep(1500)
  await shot('dark')
  await set({ theme: 'light' })
  await shot('light')
  await set({ language: 'tr', theme: 'dark' })
  await shot('tr')
  await set({ language: 'en' })
  await win.locator('[data-search-id="ptt.key"] button', { hasText: 'Change' }).click()
  await sleep(400)
  await shot('capture')
  await win.keyboard.press('Escape')
  await sleep(300)
  await set({ language: 'en', uiLevel: 'advanced', uiDebug: true })
  await sleep(800)
  for (const d of await win.locator('.ptt-debug').all()) await d.evaluate((el) => (el.open = true))
  await shot('advanced-debug')
  await set({ uiLevel: 'basic', uiDebug: false })
  await win.evaluate(() => globalThis.vizor.invoke('ptt:set', { enabled: false }))
  await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click()
  await sleep(800)
  await win.locator('.nav-item', { hasText: 'Audio' }).first().click()
  await sleep(1500)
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
