// boostui: screenshots of the redesigned Game boost page and of the engine-start button's states
// (off, mid-animation, on, error) in the dark, light and Warm Stone themes, plus Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Safe mode's boost ops only log: nothing on this PC is closed or switched.
//  - "On" uses node.exe (the process running this script) as the app the demo game's boost "closes"; the
//    safe-mode ops never touch it. "Error" is the real path: a game with nothing set up.
//  - Closes the app it started, by its PID.
// Run: node scripts/boostui-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-boostui-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
for (const g of demo.games) if (g.id === 'roblox') g.boost = { ...g.boost, closeApps: ['node.exe'], suspendApps: [], powerPlan: 'none', raisePriority: false }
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
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const open = async () => {
    await win.locator('.nav-item[data-nav="dashboard"]').first().click()
    await sleep(700)
    await win.locator('.nav-item[data-nav="boost"]').first().click()
    await sleep(1800)
  }
  const pick = async (name) => {
    await win.locator('.page-head .segmented button', { hasText: name }).first().click()
    await sleep(1200)
  }
  const hero = () => win.locator('.boost-hero')
  const engine = () => win.locator('.engine-btn')
  const heroShot = async (name) => {
    await hero().screenshot({ path: path.join(outDir, `boostui-${name}.png`) })
    console.log('saved', name)
  }
  const pageShot = async (name, height = 2600) => {
    await win.setViewportSize({ width: 1440, height })
    await sleep(900)
    await win.screenshot({ path: path.join(outDir, `boostui-${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(400)
    console.log('saved', name)
  }
  const phase = () => engine().getAttribute('data-phase')
  const waitPhase = async (want, ms = 6000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if ((await phase()) === want) return
      await sleep(80)
    }
    throw new Error(`the engine button did not reach "${want}" (it shows "${await phase()}")`)
  }

  const buttonStates = async (suffix) => {
    await pick('Valorant')
    await heroShot(`btn-off-${suffix}`)
    await engine().click()
    await waitPhase('error')
    await sleep(900) // after the flash
    await heroShot(`btn-error-${suffix}`)
    await pick('Roblox')
    await engine().click()
    await sleep(380)
    await heroShot(`btn-mid-${suffix}`)
    await waitPhase('on')
    await sleep(400)
    await heroShot(`btn-on-${suffix}`)
    await engine().click()
    await waitPhase('off')
    await sleep(300)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await open()
  await pageShot('page-basic-dark')
  await buttonStates('dark')

  await set({ theme: 'light' })
  await open()
  await pageShot('page-basic-light')
  await buttonStates('light')

  await set({ theme: 'warm-stone' })
  await open()
  await buttonStates('warm-stone')
  await set({ autoBoost: { on: true, skip: [] } })
  await pick('Roblox')
  await heroShot('auto-on-warm-stone')
  await set({ uiLevel: 'advanced' })
  await open()
  await pageShot('page-advanced-warm-stone', 4200)

  await set({ language: 'tr', uiLevel: 'basic', autoBoost: { on: false, skip: [] } })
  await open()
  await pageShot('page-basic-tr')
  await buttonStates('tr')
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
