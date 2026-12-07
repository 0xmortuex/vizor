// msimode: screenshots of the MSI mode card in Doctor (Advanced), its preview dialog, the state after a switch, and
// Debug in a light theme. Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a
// throwaway data folder, so the devices are the made-up ones (src/main/msimode/fixture.ts) and nothing on the
// PC is read or changed. Closes the app it started, by its PID.
// Run: node scripts/msimode-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-msimode-'))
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
  await win.setViewportSize({ width: 1440, height: 1700 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const card = () => win.locator('[data-search-id="msimode.card"]').first()
  const shot = async (name, target) => {
    await sleep(600)
    const file = path.join(outDir, `msimode-${name}.png`)
    if (target) await target.screenshot({ path: file })
    else await win.screenshot({ path: file })
    console.log('saved', name)
  }
  const openDoctor = async () => {
    await win.locator('.nav-item', { hasText: 'Doctor' }).first().click()
    await sleep(1500)
    await card().scrollIntoViewIfNeeded()
    await sleep(800)
  }

  await set({ uiLevel: 'advanced', uiDebug: false, navLayout: 'grouped' })
  await openDoctor()
  await shot('advanced', card())

  await card().getByRole('button', { name: /Switch NVIDIA GeForce RTX 4060 to MSI/ }).click()
  await win.waitForSelector('[role="dialog"]', { timeout: 10000 })
  await win.setViewportSize({ width: 1440, height: 900 })
  await shot('dialog')
  await win.setViewportSize({ width: 1440, height: 1700 })

  await win.locator('[role="dialog"]').getByRole('button', { name: /Make a restore point and switch/ }).click()
  await sleep(2000)
  await card().scrollIntoViewIfNeeded()
  await shot('applied', card())

  await set({ uiDebug: true, theme: 'light' })
  await openDoctor()
  await shot('debug-light', card())
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid, 0)
    process.kill(pid)
  } catch {
    // already gone
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
