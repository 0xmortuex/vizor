// Screenshots of updates and "What's new" (docs/screenshots/f-whatsnew-*.png).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder:
//    nothing is contacted or installed (the updater is never created in safe mode).
//  - data.json exists before the start (an existing install) and updates.json does not, so the Dashboard
//    shows the "What's new" card through the real start path. A second folder seeds a recorded error for Debug.
//  - Closes the app it started, by its PID.
// Run: node scripts/f-whatsnew-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

async function session(seed, run) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-whatsnew-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  for (const [name, value] of Object.entries(seed)) fs.writeFileSync(path.join(dataDir, name), JSON.stringify(value, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 900 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(2500)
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
      await win.screenshot({ path: path.join(outDir, `f-whatsnew-${name}.png`) })
      console.log('saved', name)
    }
    const reveal = async (selector) => {
      await win.locator(selector).first().scrollIntoViewIfNeeded()
      await sleep(400)
    }
    await run({ win, set, nav, shot, reveal })
  } finally {
    await app.close().catch((e) => console.error('close failed:', e.message))
    await sleep(1500)
    if (pid !== undefined && isAlive(pid)) {
      console.log('app still running, stopping PID', pid)
      process.kill(pid)
    }
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

// 1. An existing install starts 2.4.36 for the first time with updates.json: What's new on the Dashboard.
await session({ 'guide.json': { version: 1, boostGuideOpen: false, tourSeenVersion: 1, wizard: 'done' } }, async ({ win, set, nav, shot, reveal }) => {
  await set({ language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone' })
  await nav('Dashboard')
  await shot('dashboard-basic')

  await nav('Settings')
  await reveal('[data-search-id="settings.updates"]')
  await shot('settings-basic')

  await win.getByRole('button', { name: 'See all changes' }).first().click()
  await sleep(800)
  await shot('changelog')
  await win.keyboard.press('Escape')
  await sleep(400)

  await set({ language: 'tr' })
  await nav('Genel bakış')
  await shot('dashboard-tr')
  await nav('Ayarlar')
  await reveal('[data-search-id="settings.updates"]')
  await shot('settings-tr')
  await set({ language: 'en' })

  await nav('Dashboard')
  await win.getByRole('button', { name: "Dismiss what's new in version 2.4.36" }).click()
  await sleep(800)
  await shot('dashboard-dismissed')
})

// 2. Advanced + Debug with a recorded failure (the raw error and the last check), in a dark HUD theme.
await session(
  {
    'guide.json': { version: 1, boostGuideOpen: false, tourSeenVersion: 1, wizard: 'done' },
    'updates.json': {
      version: 1,
      autoCheck: false,
      channel: 'beta',
      lastCheckAt: '2026-12-06T09:41:12.000Z',
      lastError: { at: '2026-12-06T09:41:12.000Z', kind: 'offline', message: 'net::ERR_INTERNET_DISCONNECTED', code: null },
      lastRunVersion: '2.4.36',
      whatsNew: { version: '2.4.36', dismissed: true }
    }
  },
  async ({ set, nav, shot, reveal }) => {
    await set({ language: 'en', uiLevel: 'advanced', uiDebug: true, navLayout: 'grouped', theme: 'warm-stone' })
    await nav('Settings')
    await reveal('[data-search-id="settings.updates"]')
    await shot('settings-advanced-debug')
    await set({ theme: 'nvidia', uiStyle: 'hud' })
    await nav('Settings')
    await reveal('[data-search-id="settings.updates"]')
    await shot('settings-hud')
  }
)
