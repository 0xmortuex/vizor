// layout: screenshots of the page layout system on Settings (each group) and the Dashboard, in the dark,
// light and Warm Stone themes and in Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Nothing on this PC is changed.
//  - `--before`: the layout before the change (Settings as one long page), saved as layout-before-*.png.
//  - Closes the app it started, by its PID.
// Run: node scripts/layout-screenshots.mjs [--before] [--out <dir>]   (default docs/screenshots)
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-layout-'))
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

// 'advanced' is listed only at the Advanced level
const GROUPS = ['general', 'appearance', 'notifications', 'startup', 'hotkeys', 'connections', 'data', 'updates', 'about']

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
    await win.screenshot({ path: path.join(outDir, `layout-${before ? 'before-' : ''}${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(300)
    console.log('saved', name)
  }
  const fullHeight = async () => Math.min(5200, Math.max(900, (await win.evaluate(() => globalThis.document.querySelector('.content')?.scrollHeight ?? 900)) + 80))

  const run = async (suffix, groups) => {
    await open('dashboard')
    await shot(`dashboard-${suffix}`, await fullHeight())
    await open('settings')
    if (before) {
      await shot(`settings-${suffix}`, await fullHeight())
      return
    }
    for (const g of groups) {
      await win.locator(`.subnav [data-view="${g}"]`).first().click()
      await sleep(900)
      await shot(`settings-${g}-${suffix}`, await fullHeight())
    }
  }

  // the search reaches a setting in a hidden group: it opens the group, then highlights the setting
  const searchCheck = async (query, title, view, anchor) => {
    await win.locator('.subnav [data-view="general"]').first().click()
    await sleep(500)
    await win.keyboard.press('Control+K')
    await win.keyboard.press('Control+A')
    await win.keyboard.type(query)
    await sleep(900)
    await win.locator('[role="option"]').filter({ hasText: title }).filter({ hasNotText: 'Do this' }).first().click()
    await sleep(1600)
    const on = await win.locator(`.subnav [data-view="${view}"]`).first().getAttribute('aria-selected')
    const hit = await win.locator(`[data-search-id="${anchor}"]`).first().isVisible()
    if (on !== 'true' || !hit) throw new Error(`search "${query}" did not open ${view} › ${anchor} (selected ${on}, visible ${hit})`)
    console.log(`search "${query}" opened ${view} › ${anchor}`)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await run('dark', GROUPS)
  if (!before) {
    await searchCheck('quiet while', 'Quiet while I play', 'notifications', 'dnd.quiet')
    await shot('search-hit-dark')
    await searchCheck('wait before starting', 'Wait before starting', 'startup', 'startopts.delay')
    // keyboard: arrow down moves to the next group
    await win.locator('.subnav [data-view="general"]').first().click()
    await win.keyboard.press('ArrowDown')
    await sleep(500)
    if ((await win.locator('.subnav [data-view="appearance"]').first().getAttribute('aria-selected')) !== 'true') throw new Error('ArrowDown did not move to Appearance')
    console.log('keyboard: ArrowDown moved to Appearance')
  }
  await set({ theme: 'light' })
  await run('light', GROUPS)
  await set({ theme: 'warm-stone' })
  await run('warm-stone', GROUPS)
  await set({ uiLevel: 'advanced' })
  await run('advanced-warm-stone', ['general', 'appearance', 'hotkeys', 'data', 'advanced'])
  await win.setViewportSize({ width: 900, height: 900 })
  await sleep(800)
  await win.screenshot({ path: path.join(outDir, `layout-${before ? 'before-' : ''}settings-narrow-warm-stone.png`) })
  await win.setViewportSize({ width: 1440, height: 900 })
  await sleep(400)
  await set({ language: 'tr', uiLevel: 'basic' })
  await run('tr', GROUPS)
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
