// cbfilter: screenshots of the Screen page's colour-vision card (off, on with a preset, Advanced with the hotkey,
// Turkish). The colour effect itself is not in the pictures: Windows applies it after the screen is composed, and
// safe mode keeps the matrix in memory anyway.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//  - Closes the app it started, by its PID.
// Run: node scripts/cbfilter-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-cbfilter-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
Object.assign(demo.settings, { language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', startMinimized: false })
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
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
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  const card = () => win.locator('[data-search-id="cbfilter.screen.vision"]')
  const shot = async (name) => {
    await card().scrollIntoViewIfNeeded()
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `cbfilter-${name}.png`) })
    await card().screenshot({ path: path.join(outDir, `cbfilter-${name}-card.png`) })
    console.log('saved', name)
  }

  await win.locator('.nav-item', { hasText: 'Screen' }).first().click()
  await sleep(1200)
  await shot('basic-off')

  await card().getByRole('button', { name: 'Deuteranopia' }).click()
  await sleep(900)
  await shot('basic-on')

  await card().getByRole('button', { name: 'Enemy visibility' }).click()
  await sleep(900)
  await set({ uiLevel: 'advanced' })
  await invoke('screen:visionHotkey', 'CommandOrControl+Alt+V')
  await sleep(700)
  await shot('advanced-enemy')

  await set({ language: 'tr' })
  await sleep(800)
  await shot('tr')

  // One click turns it off.
  await card().locator('.card-head button', { hasText: 'Kapat' }).first().click()
  await sleep(900)
  await shot('tr-off')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
