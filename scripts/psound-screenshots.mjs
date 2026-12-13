// psound: screenshots of the Audio page (every tab, and every group of a tab with a sub-navigation) in the
// dark, light and Warm Stone themes and in Turkish. Copied from scripts/layout-screenshots.mjs.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Nothing on this PC is changed.
//  - `--before`: saved as psound-before-*.png (the layout before the change).
//  - Closes the app it started, by its PID.
// Run: node scripts/psound-screenshots.mjs [--before] [--out <dir>]   (default docs/screenshots)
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-psound-'))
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

const BASIC_TABS = ['microphone', 'soundboard', 'mixer', 'voicefx']
const ALL_TABS = ['microphone', 'soundboard', 'mixer', 'routing', 'hotkeys', 'voicefx']

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const open = async () => {
    await win.locator('.nav-item[data-nav="dashboard"]').first().click()
    await sleep(600)
    await win.locator('.nav-item[data-nav="audio"]').first().click()
    await sleep(2200)
  }
  const shot = async (name, height = 900) => {
    await win.setViewportSize({ width: 1440, height })
    await sleep(700)
    await win.screenshot({ path: path.join(outDir, `psound-${before ? 'before-' : ''}${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(300)
    console.log('saved', name)
  }
  const fullHeight = async () => Math.min(6000, Math.max(900, (await win.evaluate(() => globalThis.document.querySelector('.content')?.scrollHeight ?? 900)) + 80))
  const tab = async (id, tabs) => {
    const marked = win.locator(`[data-audio-tab="${id}"]`)
    if ((await marked.count()) > 0) await marked.first().click()
    else await win.locator('.audio-tabs button').nth(tabs.indexOf(id)).click()
    await sleep(1500)
  }

  const run = async (suffix, tabs) => {
    await open()
    for (const id of tabs) {
      await tab(id, tabs)
      const views = before ? [] : await win.locator('.lyt-page .subnav [data-view]').evaluateAll((els) => els.map((e) => e.getAttribute('data-view')))
      if (views.length === 0) {
        await shot(`${id}-${suffix}`, await fullHeight())
        continue
      }
      for (const v of views) {
        await win.locator(`.lyt-page .subnav [data-view="${v}"]`).first().click()
        await sleep(900)
        await shot(`${id}-${v}-${suffix}`, await fullHeight())
      }
    }
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await run('dark', BASIC_TABS)
  await set({ theme: 'light' })
  await run('light', BASIC_TABS)
  await set({ theme: 'warm-stone' })
  await run('warm-stone', BASIC_TABS)
  await set({ uiLevel: 'advanced' })
  await run('advanced-warm-stone', ALL_TABS)
  await set({ language: 'tr', uiLevel: 'basic' })
  await run('tr', BASIC_TABS)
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
