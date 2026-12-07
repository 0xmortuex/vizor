// Screenshots of the Debug line "Vizor uses X MB memory, Y% CPU" in Settings (docs/screenshots/light-*.png).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//  - Waits a little over a minute so the line shows the "last minute" figure, then takes it in English and Turkish.
//  - Closes the app it started, by its PID.
// Run: node scripts/light-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-light-shots-'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
fs.writeFileSync(path.join(dataDir, 'guide.json'), JSON.stringify({ version: 1, boostGuideOpen: false, tourSeenVersion: 1, wizard: 'done' }))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1280, height: 800 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  await set({ language: 'en', uiLevel: 'advanced', uiDebug: true, navLayout: 'grouped', theme: 'warm-stone' })
  await win.locator('[data-nav="settings"]').first().click()
  const line = win.locator('[data-search-id="settings.selfUsage"]')
  await line.waitFor({ timeout: 15000 })
  console.log('first:', await line.textContent())
  await win.screenshot({ path: path.join(outDir, 'light-settings-first.png') })
  await sleep(72_000)
  const text = await line.textContent()
  console.log('after a minute:', text)
  if (!/last minute/.test(text ?? '')) throw new Error(`the line does not show the last minute yet: ${text}`)
  await win.screenshot({ path: path.join(outDir, 'light-settings-debug.png') })
  await set({ language: 'tr' })
  await sleep(10_500)
  console.log('tr:', await line.textContent())
  await win.screenshot({ path: path.join(outDir, 'light-settings-debug-tr.png') })
  await set({ uiDebug: false })
  console.log('Debug off, line shown:', await line.count())
  if ((await line.count()) !== 0) throw new Error('the line is still shown without Debug')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
