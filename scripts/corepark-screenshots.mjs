// corepark: screenshots of the CPU choice in a game profile (Basic), its AC/DC values (Advanced) and the raw
// view with a left-over record (Debug), light and dark, English and Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder. Safe
//    mode's CPU settings are a pretend laptop in memory (Balanced plan with a battery): powercfg is never run.
//  - Closes the app it started, by its PID.
// Run: node scripts/corepark-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-corepark-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
const game = demo.games[0]
// A record a stopped run left: safe mode puts it back at start-up (in memory), so Debug shows nothing waiting.
fs.writeFileSync(
  path.join(dataDir, 'corepark.json'),
  JSON.stringify({
    version: 1,
    applied: {
      token: { scheme: '381b4222-f694-41f0-9685-ff5bb260df2e', changes: [{ key: 'epp', side: 'ac', before: 33, after: 0 }] },
      gameName: 'Old game',
      at: '2026-12-06T21:40:00.000Z'
    }
  })
)

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(900)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(900)
  }
  const shotOf = async (selector, name) => {
    const el = win.locator(selector).first()
    await el.scrollIntoViewIfNeeded()
    await sleep(700)
    await el.screenshot({ path: path.join(outDir, `corepark-${name}.png`) })
    console.log('saved', name)
  }

  const profiles = await invoke('profiles:get')
  const current = profiles.profiles[game.id] ?? { resolution: null, filter: null, eye: null, mic: null, boost: null }
  const max = {
    preset: 'max',
    ac: { minCores: 100, boostMode: 2, epp: 0, minState: 100, maxState: 100 },
    dc: { minCores: 100, boostMode: 2, epp: 0, minState: null, maxState: 100 }
  }
  await invoke('profiles:set', game.id, { ...current, cpu: max })

  // Basic: the one choice.
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'light', language: 'en' })
  await nav('Games')
  await win.locator('.game-row-open').first().click() // planc step 3: the game's own page
  await sleep(1200)
  await win.evaluate(() => { for (const d of globalThis.document.querySelectorAll('details.lyt-fold')) d.open = true }) // planc step 3: the profile's other rows are in its fold
  await shotOf('[data-search-id="games.profile.cpu"]', 'basic-light')
  await shotOf('[data-search-id="games.profile"]', 'panel-basic-light')

  // Advanced: AC and DC values (the pretend laptop has a battery).
  await set({ uiLevel: 'advanced' })
  await shotOf('[data-search-id="games.profile.cpuValues"]', 'advanced-light')
  await set({ theme: 'dark' })
  await shotOf('[data-search-id="games.profile.cpuValues"]', 'advanced-dark')

  // Debug: GUIDs, raw values and the left-over record.
  await set({ uiDebug: true })
  await shotOf('[data-search-id="games.profile.cpuValues"]', 'debug-dark')

  // Turkish, custom values.
  await invoke('profiles:set', game.id, { ...current, cpu: { ...max, preset: 'custom', ac: { ...max.ac, epp: 15 } } })
  await set({ language: 'tr', uiDebug: false, theme: 'light' })
  await sleep(1500)
  await shotOf('[data-search-id="games.profile.cpuValues"]', 'advanced-tr-light')
  await shotOf('[data-search-id="games.profile.cpu"]', 'basic-custom-tr-light')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already closed
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
