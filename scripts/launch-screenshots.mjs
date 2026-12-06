// Screenshots of Play from Vizor (the Play button on the Games and Library pages).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and a
//    fixture Steam library (Counter-Strike 2, app 730), like scripts/redesign-screenshots.mjs. Safe mode uses
//    the stand-in launcher: nothing on this PC is changed and no game is started.
//  - VIZOR_LAUNCH_TIMEOUT_MS=3000 so "has not started yet" (with "Undo the preparation") shows after 3 s.
//  - Closes the app it started, by its PID.
// Run: node scripts/launch-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-launch-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
Object.assign(demo.settings, { language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', startMinimized: false })
const base = demo.games[0]
demo.games = [
  { ...base, id: 'counter-strike-2', name: 'Counter-Strike 2', exe: 'cs2.exe', presetId: 'counter-strike-2', gammaPreset: 'light', bypassProfileId: null, boost: { ...base.boost, enabled: true, auto: true } },
  ...demo.games
]
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
const fixture = path.join(dataDir, 'fixture')
const steamapps = path.join(fixture, 'Steam', 'steamapps')
fs.mkdirSync(steamapps, { recursive: true })
fs.writeFileSync(path.join(steamapps, 'libraryfolders.vdf'), '"libraryfolders"\n{\n}\n')
fs.writeFileSync(path.join(steamapps, 'appmanifest_730.acf'), '"AppState"\n{\n"appid" "730"\n"name" "Counter-Strike 2"\n"installdir" "Counter-Strike Global Offensive"\n}\n')
const exe = path.join(steamapps, 'common', 'Counter-Strike Global Offensive', 'game', 'bin', 'win64', 'cs2.exe')
fs.mkdirSync(path.dirname(exe), { recursive: true })
fs.writeFileSync(exe, '')

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_LIBRARY_FIXTURE: fixture, VIZOR_LAUNCH_TIMEOUT_MS: '3000' }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root, '--disable-gpu'], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const page = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(1200)
  }
  const shot = async (name) => {
    await win.screenshot({ path: path.join(outDir, `launch-${name}.png`) })
    console.log('saved', name)
  }
  const row = (name) => win.locator('.game-row', { hasText: name }).first()

  await set({ theme: 'dark', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false })
  await page('Games')
  await row('Counter-Strike 2').locator('.play-btn button').click()
  await win.waitForSelector('.play-status', { timeout: 10000 })
  await sleep(400)
  await shot('basic-dark')

  await win.waitForSelector('.play-notices .notice', { timeout: 15000 })
  await sleep(1200)
  await shot('slow-dark')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await win.locator('.play-details summary').first().click()
  await sleep(500)
  await win.evaluate(() => globalThis.document.querySelector('.play-details')?.scrollIntoView({ block: 'center' }))
  await sleep(500)
  await shot('debug')

  await set({ theme: 'light-blue', uiLevel: 'basic', uiDebug: false })
  await win.evaluate(() => globalThis.document.querySelector('.games-list')?.scrollIntoView({ block: 'start' }))
  await sleep(500)
  await shot('slow-light')

  await set({ language: 'tr' })
  await sleep(800)
  await shot('slow-tr')
  await set({ language: 'en' })

  await row('Counter-Strike 2').locator('.play-notices button', { hasText: 'Undo the preparation' }).click()
  await sleep(1500)
  await row('Valorant').locator('.play-btn button').click()
  await win.waitForSelector('.play-notices .notice', { timeout: 10000 })
  await sleep(800)
  await shot('unknown-light')

  await set({ theme: 'dark', uiLevel: 'advanced' })
  await page('Library')
  await sleep(2500)
  await shot('library-dark')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
