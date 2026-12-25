// The README pictures (docs/screenshots), in Warm Stone at 1440x900. Build first with pnpm build:app.
// Runs the built app with VIZOR_SAFE_MODE=1, a throwaway data folder (scripts/demo-data.json) and an installed-game
// fixture; nothing on this PC is changed. The Doctor check reads this PC, so its findings are this PC's.
// Run: node scripts/readme-screenshots.mjs [--out <dir>]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const index = process.argv.indexOf('--out')
const outDir = index < 0 ? path.join(root, 'docs/screenshots') : path.resolve(process.argv[index + 1])
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-readme-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts/demo-data.json'), 'utf8'))
Object.assign(demo.settings, { language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', startMinimized: false, theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal', liveBar: 'full' })
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo))
const fixture = path.join(dataDir, 'fixture')
const steamapps = path.join(fixture, 'Steam/steamapps')
fs.mkdirSync(steamapps, { recursive: true })
fs.writeFileSync(path.join(steamapps, 'libraryfolders.vdf'), '"libraryfolders"\n{\n}\n')
for (const [id, name, exe] of [[1245620, 'ELDEN RING', 'Game/eldenring.exe'], [553850, 'HELLDIVERS 2', 'bin/helldivers2.exe']]) {
  fs.writeFileSync(path.join(steamapps, `appmanifest_${id}.acf`), `"AppState"\n{\n"appid" "${id}"\n"name" "${name}"\n"installdir" "${name}"\n}\n`)
  const target = path.join(steamapps, 'common', name, exe)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, '')
}
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_LIBRARY_FIXTURE: fixture }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'), args: [root, '--disable-gpu'], cwd: root, env })
const errors = []
try {
  const win = await app.firstWindow()
  win.on('pageerror', (error) => errors.push(error.message))
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 30000 })
  const pause = (ms = 600) => win.waitForTimeout(ms)
  await pause(3000)
  const set = async (patch) => {
    await win.evaluate((value) => globalThis.vizor.invoke('settings:update', value), patch)
    await pause(900)
  }
  const top = () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
  const open = async (page) => {
    await win.locator(`.nav-item[data-nav="${page === 'dashboard' ? 'games' : 'dashboard'}"]`).first().click()
    await pause()
    await win.locator(`.nav-item[data-nav="${page}"]`).first().click()
    await pause(1800)
    await top()
  }
  const shot = async (name) => {
    await pause()
    if (errors.length) throw new Error(errors.join('\n'))
    await win.screenshot({ path: path.join(outDir, `${name}.png`), animations: 'disabled', timeout: 60000 })
    console.log('saved', name)
  }
  // the README shows the app, not this version's notes
  await win.evaluate(() => globalThis.vizor.invoke('updates:dismissWhatsNew'))
  // a Doctor check first, so the Dashboard's readiness ring and the live bar have a result
  await open('doctor')
  await win.locator('.lyt-hero button').first().click()
  await win.waitForSelector('.doctor-summary', { timeout: 60000 })
  await pause(1500)
  await shot('doctor-basic-warm-stone')
  // the stutter finder's result, from the safe-mode recorder's sample data (src/main/dpcdoc/fixture.ts); the README says it is an example
  await win.locator('.subnav-item[data-view="stutter"]').first().click()
  await win.locator('[data-search-id="dpcdoc.stutter"]').getByRole('button', { name: 'Start the test', exact: true }).click()
  await win.waitForSelector('.dpcdoc-result', { timeout: 90000 }) // Basic records for 60 seconds
  await pause()
  await win.locator('[data-search-id="dpcdoc.stutter"]').screenshot({ path: path.join(outDir, 'stutter-result-warm-stone.png'), animations: 'disabled' })
  console.log('saved', 'stutter-result-warm-stone')
  await open('dashboard')
  await shot('dashboard-basic-warm-stone')
  await open('games')
  await shot('games-rows-warm-stone')
  await win.locator('.game-row-open').first().click()
  await win.locator('.lyt-crumbs [aria-current="page"]').waitFor({ timeout: 15000 })
  await pause(1500)
  await top()
  await shot('game-page-warm-stone')
  await open('boost')
  await shot('boost-basic-warm-stone')
  await open('screen')
  await pause(2000)
  await shot('screen-basic-warm-stone')
  await open('audio')
  await pause(8000) // the safe-mode microphone engine unpacks on its first start
  // this PC's own USB audio drop warning names the owner's headset; the public picture leaves it out
  await win.evaluate(() => globalThis.document.querySelectorAll('.devwatch-alert').forEach((el) => el.remove()))
  await shot('audio-basic-warm-stone')
  await set({ uiLevel: 'advanced' })
  await open('library')
  await shot('library-advanced-warm-stone')
  await set({ uiLevel: 'basic' })
  await open('dashboard')
  await win.keyboard.press('Control+k')
  await win.keyboard.type('overlay')
  await shot('search')
  await win.keyboard.press('Escape')
  await win.evaluate(() => globalThis.dispatchEvent(new Event('vizor:show-wizard')))
  await win.waitForSelector('.wizard')
  await win.locator('.wizard-foot').getByRole('button', { name: 'Skip this step', exact: true }).click()
  await shot('wizard-look')
} finally {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
