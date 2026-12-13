// phealth: screenshots of the Devices & health pages (Battery, Doctor, Tools, Sessions) and the other
// Advanced pages nobody else converts (Library, Gamma light) in the page layout, in the dark, light and
// Warm Stone themes and in Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Nothing on this PC is changed.
//  - `--before`: the pages before the change, saved as phealth-before-*.png.
//  - A page with a sub-navigation gets one shot per group.
//  - Closes the app it started, by its PID.
// Run: node scripts/phealth-screenshots.mjs [--before] [--out <dir>] [--only <pages>] [--renderer-url <url>]   (default docs/screenshots)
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-phealth-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
// `--renderer-url <url>`: load the renderer from a running dev server (while iterating; main stays the built one)
const ru = process.argv.indexOf('--renderer-url')
if (ru >= 0) env.ELECTRON_RENDERER_URL = process.argv[ru + 1]
// `--only <page,page>`: just these pages, dark theme only (while iterating)
const oi = process.argv.indexOf('--only')
const only = oi >= 0 ? process.argv[oi + 1].split(',') : null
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

const BASIC_PAGES = ['battery', 'doctor']
const ADVANCED_PAGES = ['doctor', 'tools', 'sessions', 'library', 'gamma']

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
    await sleep(2200)
    // the Doctor's checks take a few seconds: wait for the result in the hero
    if (page === 'doctor' && !before) await win.waitForSelector('.lyt-hero .doctor-summary', { timeout: 30000 })
  }
  const fullHeight = async () => Math.min(6000, Math.max(900, (await win.evaluate(() => globalThis.document.querySelector('.content')?.scrollHeight ?? 900)) + 80))
  const shot = async (name) => {
    await win.setViewportSize({ width: 1440, height: await fullHeight() })
    await sleep(700)
    await win.screenshot({ path: path.join(outDir, `phealth-${before ? 'before-' : ''}${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(300)
    console.log('saved', name)
  }

  const run = async (suffix, pages) => {
    for (const page of pages) {
      await open(page)
      const views = before ? [] : await win.locator('.content .subnav [data-view]').evaluateAll((els) => els.map((e) => e.getAttribute('data-view')))
      if (views.length === 0) {
        await shot(`${page}-${suffix}`)
        continue
      }
      for (const v of views) {
        await win.locator(`.content .subnav [data-view="${v}"]`).first().click()
        await sleep(900)
        await shot(`${page}-${v}-${suffix}`)
      }
    }
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  if (only) {
    await set({ uiLevel: 'advanced' })
    await run('dark', only)
  } else {
    await run('dark', BASIC_PAGES)
    await set({ uiLevel: 'advanced' })
    await run('advanced-dark', ADVANCED_PAGES)
    await set({ uiLevel: 'basic', theme: 'light' })
    await run('light', BASIC_PAGES)
    await set({ uiLevel: 'advanced' })
    await run('advanced-light', ADVANCED_PAGES)
    await set({ uiLevel: 'basic', theme: 'warm-stone' })
    await run('warm-stone', BASIC_PAGES)
    await set({ uiLevel: 'advanced' })
    await run('advanced-warm-stone', ADVANCED_PAGES)
    await set({ uiLevel: 'basic', language: 'tr' })
    await run('tr', BASIC_PAGES)
    await set({ uiLevel: 'advanced' })
    await run('advanced-tr', ADVANCED_PAGES)
    await set({ language: 'en', uiLevel: 'basic' })
  }
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
