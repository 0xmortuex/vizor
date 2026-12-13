// Screenshots of the Never touch list: "Never suggest this" in Optimize my PC, the entry under "Left as it
// is" (Advanced) with how it matched (Debug), "Never close this" in a game's boost suggestions (Library),
// the Never touch card in Settings (Advanced) and the Basic link's dialog, in dark and light, English and
// Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json), like scripts/optimize-screenshots.mjs. Safe mode changes nothing on the PC;
//    its start-up list is the made-up sample.
//  - Closes the app it started, by its PID.
// Run: node scripts/nevertouch-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-nevertouch-'))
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
  await win.setViewportSize({ width: 1440, height: 1600 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.gcc.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const shot = async (name, locator) => {
    await sleep(600)
    const file = path.join(outDir, `nevertouch-${name}.png`)
    await locator.scrollIntoViewIfNeeded()
    await locator.screenshot({ path: file })
    console.log('saved', name)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(900)
  }
  const card = win.locator('[data-search-id="optimize.card"]') // planc: the Optimize row on Home (plan and result open under it)
  const openPlan = async (go) => {
    await nav(go.dashboard)
    const cancel = card.getByRole('button', { name: go.cancel, exact: true })
    if (await cancel.count()) await cancel.click()
    await card.getByRole('button', { name: go.optimize, exact: true }).click()
    await card.locator('.optimize-plan').waitFor({ timeout: 20000 })
    await sleep(1200)
  }

  const en = { dashboard: 'Dashboard', settings: 'Settings', optimize: 'Optimize my PC', cancel: 'Cancel', neverSuggest: 'Never suggest this', neverClose: 'Never close this', title: 'Never touch' }
  const tr = { dashboard: 'Genel bakış', settings: 'Ayarlar', optimize: 'Bilgisayarımı iyileştir', cancel: 'İptal', neverSuggest: 'Bunu asla önerme', neverClose: 'Bunu asla kapatma', title: 'Asla dokunma' }

  // English, dark, Basic: the plan with "Never suggest this", then after using it on Steam
  await set({ language: 'en', theme: 'dark', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', neverTouch: [] })
  await openPlan(en)
  await shot('en-dark-plan', card)
  await card.getByRole('button', { name: 'Never suggest turning off Steam' }).click()
  await sleep(2500)
  await shot('en-dark-plan-after', card)

  // Advanced and Debug: "Left as it is" with the reason and how it matched
  await set({ uiLevel: 'advanced', uiDebug: true })
  await openPlan(en)
  await shot('en-dark-debug-plan', card)

  // Light, Advanced: the card in Settings (Debug off, then on)
  await set({ theme: 'light', uiDebug: false })
  await nav(en.settings)
  const ntCard = win.locator('[data-search-id="settings.neverTouch"]')
  await shot('en-light-settings', ntCard)
  await set({ uiDebug: true })
  await shot('en-light-settings-debug', ntCard)

  // Library (Advanced): a game's boost suggestions with "Never close this"
  await set({ theme: 'dark', uiDebug: false })
  await nav('Library')
  await win.waitForSelector('.lib-card', { timeout: 30000 })
  await win.locator('.lib-card', { hasText: 'Counter-Strike 2' }).first().click()
  await win.waitForSelector('.lib-actions', { timeout: 15000 })
  await sleep(800)
  const boostCard = win.locator('.card', { hasText: 'Close while playing' }).first()
  await win.getByRole('button', { name: 'Never close Spotify.exe' }).click()
  await sleep(1500)
  await shot('en-dark-library', boostCard)

  // Basic: the link on the Optimize card and its dialog
  await set({ uiLevel: 'basic', uiDebug: false, theme: 'light' })
  await nav(en.dashboard)
  const cancel = card.getByRole('button', { name: en.cancel, exact: true })
  if (await cancel.count()) await cancel.click()
  await sleep(600)
  await shot('en-light-basic-link', card)
  await card.getByRole('button', { name: /^Apps Vizor leaves alone/ }).click()
  await sleep(900)
  await shot('en-light-basic-dialog', win.locator('.modal'))
  await win.keyboard.press('Escape')
  await sleep(500)

  // Turkish: dark plan after "Bunu asla önerme" and the Settings card in light
  await set({ language: 'tr', theme: 'dark', uiLevel: 'advanced', uiDebug: false, neverTouch: [] })
  await openPlan(tr)
  await card.getByRole('button', { name: 'Steam için kapatmayı asla önermeyin' }).click()
  await sleep(2500)
  await shot('tr-dark-plan-after', card)
  await set({ theme: 'light' })
  await nav(tr.settings)
  await shot('tr-light-settings', win.locator('[data-search-id="settings.neverTouch"]'))
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
