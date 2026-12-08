// dpcdoc: screenshots of the stutter driver finder (Doctor) and the crackle doctor (Audio › App volumes).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Safe mode's recorder is a fake with sample data: no trace is recorded
//    and nothing on this PC is changed.
//  - Closes the app it started, by its PID.
// Run: node scripts/dpcdoc-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-dpcdoc-'))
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
  await win.setViewportSize({ width: 1440, height: 1800 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const openDoctor = async () => {
    await win.locator('.nav-item[data-nav="dashboard"]').first().click()
    await sleep(800)
    await win.locator('.nav-item[data-nav="doctor"]').first().click()
    await sleep(2500)
  }
  const openAudio = async (tab) => {
    await win.locator('.nav-item[data-nav="dashboard"]').first().click()
    await sleep(800)
    await win.locator('.nav-item[data-nav="audio"]').first().click()
    await sleep(1200)
    await win.locator('.audio-tabs').getByRole('button', { name: tab, exact: true }).click()
    await sleep(1800)
  }
  const shot = async (anchor, name) => {
    const card = win.locator(`[data-search-id="${anchor}"]`)
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await sleep(700)
    await card.screenshot({ path: path.join(outDir, `dpcdoc-${name}.png`) })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openDoctor()
  await shot('dpcdoc.stutter', 'idle-dark')
  await win.evaluate(() => globalThis.vizor.invoke('dpcdoc:start', 'stutter', 30))
  await openDoctor()
  await sleep(4000)
  await shot('dpcdoc.stutter', 'recording-dark')
  await sleep(30_000)
  await openDoctor()
  await shot('dpcdoc.stutter', 'stutter-basic-dark')
  await openAudio('App volumes')
  await shot('dpcdoc.audio', 'audio-basic-dark')
  await set({ theme: 'light' })
  await openDoctor()
  await shot('dpcdoc.stutter', 'stutter-basic-light')
  await set({ theme: 'dark', language: 'tr' })
  await openDoctor()
  await shot('dpcdoc.stutter', 'stutter-basic-tr')
  await set({ language: 'en', uiLevel: 'advanced' })
  await openDoctor()
  await shot('dpcdoc.stutter', 'stutter-advanced-dark')
  await set({ uiDebug: true })
  await openDoctor()
  await shot('dpcdoc.stutter', 'stutter-debug-dark')
  await set({ uiLevel: 'basic', uiDebug: false })
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
