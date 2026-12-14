// pivottools: screenshots of the Pivot-inspired tools (keep-or-revert dialog, stretched presets, eye protection key,
// VALORANT pause, This PC on the Doctor page and in the wizard).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder: the display
//    is the made-up one in memory, the hardware is made up, nothing on the PC changes.
//  - Closes the app it started, by its PID.
// Run: node scripts/pivottools-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pivottools-'))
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
    await sleep(1200)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `pivottools-${name}.png`) })
    console.log('saved', name)
  }
  const show = async (anchor) => {
    // planc step 6b: a row in a closed "More options" fold is not visible; open its fold first
    await win.evaluate((a) => {
      const fold = globalThis.document.querySelector(`[data-search-id="${a}"]`)?.closest('details.lyt-fold')
      if (fold && !fold.open) fold.querySelector(':scope > summary').click()
    }, anchor)
    await win.locator(`[data-search-id="${anchor}"]`).first().scrollIntoViewIfNeeded()
    await sleep(600)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await nav('Screen')
  await win.getByRole('radio', { name: 'Resolution' }).or(win.getByRole('button', { name: 'Resolution', exact: true })).first().click()
  await sleep(1000)
  await show('pivottools.stretch')
  await shot('stretch')

  // Apply 1440 x 1080 from the list: the keep-or-revert dialog opens with its countdown.
  await win.evaluate(() => globalThis.vizor.invoke('screen:resAdd', { width: 1440, height: 1080 }).catch(() => undefined))
  await nav('Dashboard')
  await nav('Screen')
  await win.getByRole('radio', { name: 'Resolution' }).or(win.getByRole('button', { name: 'Resolution', exact: true })).first().click()
  await sleep(800)
  const row = win.locator('[role="listitem"]', { hasText: '1440 x 1080' }).first()
  await row.getByRole('button', { name: 'Apply' }).click()
  await win.waitForSelector('.modal', { timeout: 5000 })
  await sleep(2500)
  await shot('res-confirm')
  await win.getByRole('button', { name: 'Keep', exact: true }).click()
  await sleep(1200)
  await shot('res-kept')

  await set({ uiLevel: 'advanced' })
  await nav('Dashboard')
  await nav('Screen')
  await win.getByRole('radio', { name: 'Picture filter' }).or(win.getByRole('button', { name: 'Picture filter', exact: true })).first().click().catch(() => undefined)
  await sleep(1000)
  await win.evaluate(() => globalThis.vizor.invoke('pivottools:eyeHotkey', 'CommandOrControl+Shift+E'))
  await sleep(600)
  await show('pivottools.eyeHotkey')
  await shot('eye-key')

  await set({ uiLevel: 'basic' })
  await nav('Settings')
  await show('pivottools.valorant')
  await shot('valorant')

  await nav('Doctor')
  await show('pivottools.hardware')
  await shot('hardware')

  await set({ theme: 'nvidia', uiStyle: 'hud', uiSize: 'large' }).catch(() => undefined)
  await nav('Dashboard')
  await nav('Doctor')
  await show('pivottools.hardware')
  await shot('hardware-hud-large')

  await win.evaluate(() => globalThis.dispatchEvent(new Event('vizor:show-wizard')))
  await win.waitForSelector('.wizard', { timeout: 5000 })
  for (let n = 0; n < 3; n++) {
    await sleep(900)
    await win.locator('.wizard-foot').getByRole('button', { name: 'Next', exact: true }).click()
  }
  await sleep(2500)
  await win.locator('.wizard').getByText('This PC').first().scrollIntoViewIfNeeded().catch(() => undefined)
  await sleep(600)
  await shot('wizard')
  await win.keyboard.press('Escape')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
