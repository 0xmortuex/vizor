/* global document -- used inside win.evaluate callbacks, which run in the app page */
// pivotlook: screenshots of the winter themes and the snow, plus two live checks in the real app:
//  - the snow canvas is gone (no animation frame) while the window is minimized and back after restore;
//  - the CPU use of the main window's renderer with heavy snow.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//  - Closes the app it started, by its PID.
// Run: node scripts/pivotlook-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pivotlook-'))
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
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape')
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(900)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `pivotlook-${name}.png`) })
    console.log('saved', name)
  }
  const hasCanvas = () => win.evaluate(() => document.querySelector('.snow-layer') !== null)

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', snow: 'auto', theme: 'warm-stone' })
  await nav('Dashboard')
  if (await hasCanvas()) throw new Error('snow falls with a non-winter theme on Auto')

  for (const theme of ['winter', 'christmas', 'light-ice']) {
    await set({ theme })
    if (!(await hasCanvas())) throw new Error(`no snow with ${theme} on Auto`)
    await sleep(4000) // let some snow settle on the bank
    await shot(`${theme}-dashboard`)
  }

  await set({ theme: 'winter', snow: 'heavy' })
  await sleep(4000)
  await shot('snow-heavy')

  // CPU of the main window's renderer while snow falls (light, then heavy)
  const measureCpu = () => app.evaluate(async ({ app: a, BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html'))
    if (!w) throw new Error('no main window')
    const rendererPid = w.webContents.getOSProcessId()
    a.getAppMetrics() // the first call starts the measurement
    await new Promise((r) => setTimeout(r, 5000))
    const m = a.getAppMetrics().find((x) => x.pid === rendererPid)
    if (!m) throw new Error('no metrics for the main renderer')
    return m.cpu.percentCPUUsage
  })
  console.log(`main renderer CPU, heavy snow: ${(await measureCpu()).toFixed(2)}% of one core`)
  await set({ snow: 'light' })
  console.log(`main renderer CPU, light snow: ${(await measureCpu()).toFixed(2)}% of one core`)
  await set({ snow: 'off' })
  console.log(`main renderer CPU, no snow: ${(await measureCpu()).toFixed(2)}% of one core`)
  await set({ snow: 'heavy' })

  // minimized: the page is hidden and the canvas (and its animation frame) is gone; it comes back after restore
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html'))?.minimize())
  await sleep(1500)
  const minimized = await win.evaluate(() => ({ state: document.visibilityState, canvas: document.querySelector('.snow-layer') !== null }))
  console.log('minimized:', JSON.stringify(minimized))
  if (minimized.canvas) throw new Error('the snow canvas is still there while minimized')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('index.html'))?.restore())
  await sleep(1500)
  if (!(await hasCanvas())) throw new Error('the snow did not come back after restore')
  console.log('restored: snow falls again')

  // Settings › Theme and look with the winter group and the Snow row; then About
  await set({ snow: 'auto', theme: 'christmas' })
  await nav('Settings')
  await win.locator('details[data-search-id="settings.theme"] summary').click()
  await sleep(500)
  await win.locator('[data-search-id="pivotlook.winter"]').scrollIntoViewIfNeeded()
  await win.evaluate(() => document.querySelector('[data-search-id="pivotlook.winter"]')?.scrollIntoView({ block: 'start' }))
  await shot('settings')
  await set({ language: 'tr' })
  await shot('settings-tr')
  await set({ language: 'en' })
  await win.evaluate(() => document.querySelector('[data-search-id="pivotlook.about"]')?.scrollIntoView({ block: 'center' }))
  await shot('about')

  // the in-game overlay follows the new themes (ovtheme); a striped "game" behind it
  await win.evaluate(() => globalThis.vizor.invoke('overlay:toggle'))
  await sleep(2500)
  for (const theme of ['winter', 'christmas', 'light-ice']) {
    await set({ theme })
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('overlay.html'))
      if (!w || !w.isVisible()) throw new Error('the overlay window is not shown')
      await w.webContents.executeJavaScript(
        `document.body.style.background = 'repeating-linear-gradient(60deg, #ffffff 0 18px, #101010 18px 36px, #d9a33a 36px 54px, #2f6bd8 54px 72px)'; 0`
      )
      await new Promise((r) => setTimeout(r, 400))
      return (await w.webContents.capturePage()).toPNG().toString('base64')
    })
    fs.writeFileSync(path.join(outDir, `pivotlook-overlay-${theme}.png`), Buffer.from(b64, 'base64'))
    console.log('saved overlay', theme)
  }
  await win.evaluate(() => globalThis.vizor.invoke('overlay:toggle'))
  await set({ theme: 'christmas' })

  // search finds the snow setting
  await nav('Dashboard')
  await win.keyboard.press('Control+k')
  await win.keyboard.type('snow', { delay: 40 })
  await sleep(800)
  await shot('search')
  await win.keyboard.press('Escape')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
