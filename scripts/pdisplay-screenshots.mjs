// pdisplay: screenshots of the Display pages (Screen, Overlay, Crosshair) in the page layout, in the dark,
// light and Warm Stone themes, in Turkish, and at the Advanced level.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Nothing on this PC is changed.
//  - `--before`: names the files pdisplay-before-*.png (the pages before the change).
//  - A page with a sub-navigation is shot once per group; before the change the Screen page had two
//    Segmented tabs, which are shot the same way.
//  - Closes the app it started, by its PID.
// Run: node scripts/pdisplay-screenshots.mjs [--before] [--out <dir>]   (default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const before = process.argv.includes('--before')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pdisplay-'))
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

const PAGES = ['screen', 'overlay', 'crosshair']

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const open = async (page) => {
    await win.locator('.nav-item[data-nav="dashboard"]').first().click()
    await sleep(600)
    await win.locator(`.nav-item[data-nav="${page}"]`).first().click()
    await sleep(1800)
  }
  const shot = async (name, height = 900) => {
    await win.setViewportSize({ width: 1440, height })
    await sleep(700)
    await win.screenshot({ path: path.join(outDir, `pdisplay-${before ? 'before-' : ''}${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(300)
    console.log('saved', name)
  }
  const fullHeight = async () => Math.min(5200, Math.max(900, (await win.evaluate(() => globalThis.document.querySelector('.content')?.scrollHeight ?? 900)) + 80))

  /** The groups of the open page: the sub-navigation's views, or (before) the Screen page's Segmented tabs. */
  const groups = async () => {
    const views = win.locator('.subnav [data-view]')
    const n = await views.count()
    if (n > 0) {
      const ids = []
      for (let k = 0; k < n; k++) ids.push(await views.nth(k).getAttribute('data-view'))
      return ids.map((id) => ({ id, click: () => win.locator(`.subnav [data-view="${id}"]`).first().click() }))
    }
    const tabs = win.locator('.page > .segmented button')
    const m = await tabs.count()
    const out = []
    for (let k = 0; k < m; k++) out.push({ id: `tab${k + 1}`, click: () => tabs.nth(k).click() })
    return out
  }

  const run = async (suffix) => {
    for (const page of PAGES) {
      await open(page)
      const list = await groups()
      if (list.length === 0) {
        await shot(`${page}-${suffix}`, await fullHeight())
        continue
      }
      for (const g of list) {
        await g.click()
        await sleep(900)
        await shot(`${page}-${g.id}-${suffix}`, await fullHeight())
      }
    }
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await run('dark')
  await set({ theme: 'light' })
  await run('light')
  await set({ theme: 'warm-stone' })
  await run('warm-stone')
  await set({ uiLevel: 'advanced' })
  await run('advanced-warm-stone')
  await set({ theme: 'dark' })
  await win.setViewportSize({ width: 900, height: 900 })
  await sleep(800)
  await open('screen')
  await win.screenshot({ path: path.join(outDir, `pdisplay-${before ? 'before-' : ''}screen-narrow-dark.png`) })
  await win.setViewportSize({ width: 1440, height: 900 })
  await sleep(400)
  await set({ language: 'tr', uiLevel: 'basic' })
  await run('tr')
  await set({ language: 'en' })
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
