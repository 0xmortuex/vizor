// pplay: screenshots of the Play and Performance pages on the page layout (Games with its per-game panel,
// Network, Bypass) in the dark, light and Warm Stone themes and in Turkish, Basic and Advanced.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Nothing on this PC is changed.
//  - `--before`: names the files pplay-before-*.png (the layout before the change).
//  - Closes the app it started, by its PID.
// Run: node scripts/pplay-screenshots.mjs [--before] [--out <dir>]   (default docs/screenshots)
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pplay-'))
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

const NET_TABS = ['ping', 'quality', 'dns', 'doctor', 'isp', 'wifi']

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
    await win.locator(`.nav-item[data-nav="${page === 'dashboard' ? 'games' : 'dashboard'}"]`).first().click()
    await sleep(600)
    await win.locator(`.nav-item[data-nav="${page}"]`).first().click()
    await sleep(1800)
  }
  const shot = async (name, height = 900) => {
    await win.setViewportSize({ width: 1440, height })
    await sleep(700)
    await win.screenshot({ path: path.join(outDir, `pplay-${before ? 'before-' : ''}${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(300)
    console.log('saved', name)
  }
  const fullHeight = async () => Math.min(5200, Math.max(900, (await win.evaluate(() => globalThis.document.querySelector('.content')?.scrollHeight ?? 900)) + 80))
  // a Network group: the sub-navigation after the change, the segmented tabs before it
  const netTab = async (id) => {
    const sub = win.locator(`.subnav [data-view="${id}"]`)
    if ((await sub.count()) > 0) await sub.first().click()
    else await win.locator('.netq-tabs .segmented button').nth(NET_TABS.indexOf(id)).click()
    await sleep(1500)
  }
  // planc step 3: a game opens as its own page (Open in the list); the crumb goes back to the list
  const openFirstGame = async () => {
    const row = win.locator('.game-row-open').first()
    if ((await row.count()) > 0) await row.click()
    await sleep(1500)
  }
  const toList = async () => {
    const back = win.locator('.lyt-crumbs button').first()
    if ((await back.count()) > 0) await back.click()
    await sleep(800)
  }

  const run = async (suffix, advanced) => {
    await open('games')
    await toList()
    await shot(`games-${suffix}`)
    await openFirstGame()
    await shot(`games-open-${suffix}`, await fullHeight())
    await open('network')
    if (advanced) {
      for (const tab of NET_TABS) {
        await netTab(tab)
        await shot(`network-${tab}-${suffix}`, await fullHeight())
      }
    } else {
      await shot(`network-${suffix}`, await fullHeight())
    }
    await open('bypass')
    await shot(`bypass-${suffix}`, await fullHeight())
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await run('dark', false)
  await set({ theme: 'light' })
  await run('light', false)
  await set({ theme: 'warm-stone' })
  await run('warm-stone', false)
  await set({ uiLevel: 'advanced' })
  await run('advanced-warm-stone', true)
  await set({ theme: 'dark' })
  await run('advanced-dark', true)
  await set({ theme: 'warm-stone' })
  await win.setViewportSize({ width: 900, height: 900 })
  await sleep(800)
  await open('network')
  await win.screenshot({ path: path.join(outDir, `pplay-${before ? 'before-' : ''}network-narrow-warm-stone.png`) })
  await open('games')
  await openFirstGame()
  await win.screenshot({ path: path.join(outDir, `pplay-${before ? 'before-' : ''}games-narrow-warm-stone.png`) })
  await win.setViewportSize({ width: 1440, height: 900 })
  await sleep(400)
  await set({ language: 'tr', uiLevel: 'basic' })
  await run('tr', false)
  await set({ uiLevel: 'advanced' })
  await run('advanced-tr', true)
  await set({ language: 'en', uiLevel: 'basic' })
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
