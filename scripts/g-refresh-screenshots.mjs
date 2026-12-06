// Screenshots of the Screen page's resolution card when NVIDIA refuses a custom resolution (refresh).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like
//    scripts/foundation-screenshots.mjs. Safe mode's made-up NVIDIA driver is told to refuse 144 Hz
//    (VIZOR_SAFE_NV_REFUSE), so the display of this PC is never touched.
//  - Shots: the refusal in Basic, the same in Debug, and the Go back button with its exact rate after "Try at 60 Hz".
//  - Closes the app it started, by its PID.
// Run: node scripts/g-refresh-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-g-refresh-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_SAFE_NV_REFUSE: 'auto@144' }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const shot = async (name) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `refresh-${name}.png`) })
    console.log('saved', name)
  }
  const openResolution = async () => {
    await win.locator('.nav-item', { hasText: 'Screen' }).first().click()
    await sleep(900)
    await win.getByRole('radio', { name: 'Resolution' }).or(win.getByRole('button', { name: 'Resolution', exact: true })).first().click()
    await sleep(900)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await openResolution()
  const row = win.locator('[role="listitem"]', { hasText: '1720 x 1080' }).first()
  await row.getByRole('button', { name: 'Apply' }).click()
  await sleep(1200)
  await shot('basic')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await openResolution()
  await shot('debug')

  await set({ uiLevel: 'basic', uiDebug: false })
  await openResolution()
  await win.getByRole('button', { name: 'Try at 60 Hz' }).click()
  await sleep(1200)
  await shot('after-60')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already closed
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
