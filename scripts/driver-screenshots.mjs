// Screenshots of the graphics driver check (driver): the Doctor card at each detail level, dark and light,
// Turkish, every made-up scenario, and the Dashboard tile.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder per
//    scenario, like scripts/foundation-screenshots.mjs. Safe mode uses made-up adapters and made-up NVIDIA
//    answers (VIZOR_DRIVER_SCENARIO): nothing on this PC is read and nothing is sent.
//  - --live runs once with VIZOR_DRIVER_LIVE=1 instead (real read-only detection and one real NVIDIA lookup) and
//    prints what it found; its screenshots go to --out (give a folder outside the repo).
// Run: node scripts/driver-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
const live = process.argv.includes('--live')
fs.mkdirSync(outDir, { recursive: true })
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function withApp(extraEnv, body) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-driver-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, ...extraEnv }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  console.log('started app, PID', app.process().pid, JSON.stringify(extraEnv))
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1000 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(2500)
    const set = async (patch) => {
      await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
      await sleep(700)
    }
    const nav = async (label) => {
      await win.locator('.nav-item', { hasText: label }).first().click()
      await sleep(1500)
    }
    const shot = async (name) => {
      await sleep(600)
      await win.screenshot({ path: path.join(outDir, `driver-${name}.png`) })
      console.log('saved', name)
    }
    const showCard = async (selector = '[data-search-id="driver.card"]') => {
      await win.locator(selector).first().scrollIntoViewIfNeeded()
      await win.waitForSelector('[data-search-id="driver.card"] .driver-sentence, [data-search-id="driver.card"] .notice', { timeout: 30000 })
      await win.locator(selector).first().scrollIntoViewIfNeeded()
      await sleep(400)
    }
    const showTile = async () => {
      const tile = win.locator('.ds-tile', { has: win.locator('.ds-tile-label', { hasText: /graphics driver|ekran kartı sürücüsü/i }) }).first()
      await tile.waitFor({ timeout: 30000 })
      await tile.scrollIntoViewIfNeeded()
      await win.evaluate(() => globalThis.document.querySelector('.main, main')?.scrollBy(0, 200))
      await sleep(400)
    }
    await body({ win, set, nav, shot, showCard, showTile })
  } finally {
    await app.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const dark = { theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal' }
const light = { theme: 'light-blue', uiStyle: 'soft', uiSize: 'normal' }
const basic = { uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en' }

if (live) {
  await withApp({ VIZOR_DRIVER_LIVE: '1' }, async ({ win, set, nav, shot, showCard }) => {
    await set({ ...dark, ...basic })
    const snap = await win.evaluate(() => globalThis.vizor.invoke('driver:get'))
    console.log(JSON.stringify(snap.statuses.map((s) => ({ name: s.gpu.name, vendor: s.gpu.vendor, windows: s.gpu.windowsVersion, installed: s.gpu.publicVersion, state: s.state, latest: s.latest, error: s.error })), null, 2))
    console.log('nvidia-smi:', JSON.stringify(snap.nvidiaSmi))
    for (const s of snap.statuses) if (s.lookup) console.log('request:', s.lookup.requestUrl)
    await nav('Doctor')
    await showCard()
    await shot('live-basic')
    await set({ uiLevel: 'advanced', uiDebug: true })
    await nav('Doctor')
    await showCard('.driver-debug')
    await shot('live-debug')
  })
} else {
  await withApp({ VIZOR_DRIVER_SCENARIO: 'update' }, async ({ set, nav, shot, showCard, showTile }) => {
    await set({ ...dark, ...basic })
    await nav('Dashboard')
    await showTile()
    await shot('dashboard-tile')
    await nav('Doctor')
    await showCard()
    await shot('basic-update-dark')
    await set(light)
    await nav('Doctor')
    await showCard()
    await shot('basic-update-light')
    await set({ ...dark, uiLevel: 'advanced', uiDebug: false })
    await nav('Doctor')
    await showCard()
    await shot('advanced')
    await set({ uiLevel: 'advanced', uiDebug: true })
    await nav('Doctor')
    await showCard('.driver-debug')
    await shot('debug')
    await set({ ...basic, uiLevel: 'basic', uiDebug: false, language: 'tr' })
    await nav('Doktor')
    await showCard()
    await shot('basic-update-tr')
    await nav('Genel bakış')
    await showTile()
    await shot('dashboard-tile-tr')
  })
  await withApp({ VIZOR_DRIVER_SCENARIO: 'current' }, async ({ win, set, nav, shot, showCard }) => {
    await set({ ...light, ...basic })
    await nav('Doctor')
    await showCard()
    await shot('basic-current-light')
    await nav('Dashboard')
    await win.locator('.ds-tile-grid').first().scrollIntoViewIfNeeded()
    await shot('dashboard-no-tile')
  })
  await withApp({ VIZOR_DRIVER_SCENARIO: 'offline' }, async ({ set, nav, shot, showCard }) => {
    await set({ ...dark, ...basic })
    await nav('Doctor')
    await showCard()
    await shot('basic-offline-dark')
    await set({ language: 'tr' })
    await nav('Doktor')
    await showCard()
    await shot('basic-offline-tr')
  })
  await withApp({ VIZOR_DRIVER_SCENARIO: 'amd' }, async ({ set, nav, shot, showCard }) => {
    await set({ ...dark, ...basic })
    await nav('Doctor')
    await showCard()
    await shot('basic-amd-dark')
  })
  await withApp({ VIZOR_DRIVER_SCENARIO: 'hybrid' }, async ({ set, nav, shot, showCard }) => {
    await set({ ...light, ...basic, uiLevel: 'advanced' })
    await nav('Doctor')
    await showCard()
    await shot('advanced-hybrid-light')
  })
}
