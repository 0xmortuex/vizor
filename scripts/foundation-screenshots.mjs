// Screenshots of the redesign foundation: both navigation layouts, the detail levels, the header search,
// every setup wizard step and one HUD theme.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/look-screenshots.mjs. Settings are changed through settings:update, the live path.
//  - The wizard is opened the way Settings opens it (the vizor:show-wizard event) and walked with Next.
//  - Closes the app it started, by its PID.
// Run: node scripts/foundation-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-foundation-'))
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
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(900)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `foundation-${name}.png`) })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await nav('Dashboard')
  await shot('b-basic')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await nav('Settings')
  await shot('b-advanced-debug')

  await set({ navLayout: 'rail' })
  await nav('Overlay').catch(async () => {
    await win.locator('.rail-item').nth(2).click()
    await sleep(900)
  })
  await shot('a')
  await set({ navLayout: 'grouped', uiLevel: 'basic', uiDebug: false })

  await nav('Dashboard')
  await win.keyboard.press('Control+k')
  await win.keyboard.type('overlay', { delay: 40 })
  await sleep(800)
  await shot('search')
  await win.keyboard.press('Escape')
  await sleep(400)

  await win.evaluate(() => globalThis.dispatchEvent(new Event('vizor:show-wizard')))
  await win.waitForSelector('.wizard', { timeout: 5000 })
  for (const step of ['language', 'look', 'level', 'requirements', 'games', 'saves', 'startup']) {
    await sleep(1200)
    await shot(`wizard-${step}`)
    // the first three are answered (Next), the rest skipped, so the summary shows both
    const name = ['language', 'look', 'level'].includes(step) ? 'Next' : 'Skip this step'
    await win.locator('.wizard-foot').getByRole('button', { name, exact: true }).click()
  }
  await sleep(1200)
  await shot('wizard-done')
  await win.keyboard.press('Escape')
  await sleep(600)

  await set({ theme: 'nvidia', uiStyle: 'hud', uiLevel: 'advanced' })
  await nav('Dashboard')
  await sleep(1200)
  await shot('hud')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
